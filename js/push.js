// Web Push 購読の管理。
// - 通知オン: 許可 → pushManager.subscribe → 自分のメンバードキュメントへ保存
// - 通知オフ: メンバードキュメントから削除 → 購読解除
// - 部屋を開いた時: 通知オンなのに購読が無い/変わっていたら静かに再購読
// - 発言送信後: 送信係 Worker へ fire-and-forget で通知依頼

import {
  doc,
  updateDoc,
  deleteField,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { VAPID_PUBLIC_KEY, PUSH_WORKER_URL } from "./firebase-config.js";

export function pushSupported() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    !!VAPID_PUBLIC_KEY
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

function applicationServerKeyMatches(subscription) {
  const current = subscription.options?.applicationServerKey;
  if (!current) return false;
  const expected = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  const actual = new Uint8Array(current);
  if (actual.length !== expected.length) return false;
  return actual.every((b, i) => b === expected[i]);
}

/**
 * 現在の端末の購読を取得する（無ければ作る）。
 * 鍵が古い購読は作り直す。失敗したら例外を投げる。
 */
async function ensureSubscription() {
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !applicationServerKeyMatches(subscription)) {
    await subscription.unsubscribe().catch(() => {});
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  return subscription;
}

function memberDocRef(roomId, uid) {
  return doc(db, "rooms", roomId, "members", uid);
}

/**
 * 通知オンの処理。許可リクエストは呼び出し側（タップの流れ）で済ませること。
 * 購読して自分のメンバードキュメントに保存する。
 */
export async function enablePushForRoom(roomId, user) {
  const subscription = await ensureSubscription();
  await updateDoc(memberDocRef(roomId, user.uid), {
    notify: true,
    pushSubscription: JSON.stringify(subscription.toJSON()),
  });
}

/** 通知オフの処理。保存済み購読を消して、端末の購読も解除する。 */
export async function disablePushForRoom(roomId, user) {
  await updateDoc(memberDocRef(roomId, user.uid), {
    notify: false,
    pushSubscription: deleteField(),
  });
  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) await subscription.unsubscribe();
    } catch (e) {
      console.warn("push unsubscribe failed", e);
    }
  }
}

let syncInFlight = false;

/**
 * 部屋を開いた時の静かな同期。
 * 通知オンで許可済みなのに購読が無い／変わっている場合だけ更新する。
 * 失敗しても画面には出さない。
 */
export async function syncPushSubscription(roomId, user, myMember) {
  if (syncInFlight) return;
  if (!myMember?.notify) return;
  if (!pushSupported()) return;
  if (Notification.permission !== "granted") return;
  syncInFlight = true;
  try {
    const subscription = await ensureSubscription();
    const serialized = JSON.stringify(subscription.toJSON());
    if (myMember.pushSubscription !== serialized) {
      await updateDoc(memberDocRef(roomId, user.uid), {
        pushSubscription: serialized,
      });
    }
  } catch (e) {
    console.warn("push subscription sync failed", e);
  } finally {
    syncInFlight = false;
  }
}

/**
 * 発言送信後に、相手へのプッシュ通知を送信係 Worker に依頼する。
 * 結果は待たないし、失敗しても何も起きない。
 */
export function requestPartnerPush(user, roomId, title, body) {
  if (
    !PUSH_WORKER_URL ||
    !PUSH_WORKER_URL.startsWith("https://") ||
    PUSH_WORKER_URL.includes("YOUR_")
  ) {
    return; // 送信係が未設定の間は何もしない
  }
  (async () => {
    const idToken = await user.getIdToken();
    await fetch(PUSH_WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        idToken,
        roomId,
        title,
        body,
        url: `./#/room/${roomId}`,
      }),
      keepalive: true,
    });
  })().catch((e) => console.warn("push request failed", e));
}
