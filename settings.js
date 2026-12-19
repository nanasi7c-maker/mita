// 部屋の設定画面。
// - 部屋のタイトル・説明・世界観設定（双方が編集可能）
// - 自分のキャラ（名前・プロフィール・アイコン）
// - 相手のキャラ（閲覧のみ）
// - 通知のオン／オフ（部屋ごと）

import {
  collection,
  doc,
  onSnapshot,
  updateDoc,
  setDoc,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { VAPID_PUBLIC_KEY } from "./firebase-config.js";
import {
  el,
  toast,
  copyText,
  avatarImg,
  compressIconImage,
} from "./util.js";
import { partnerUidOf, roomDisplayTitle } from "./data.js";

export function renderRoomSettings(root, user, roomId) {
  const cleanups = [];
  let room = null;
  let members = new Map();
  let formDirty = false;

  const titleEl = el("div", { class: "chat-title", text: "部屋の設定" });
  const header = el("header", { class: "app-header chat-header" }, [
    el("button", {
      class: "btn btn-small btn-ghost",
      text: "‹ チャット",
      onclick: () => {
        location.hash = `#/room/${roomId}`;
      },
    }),
    titleEl,
    el("span", { class: "header-spacer" }),
  ]);

  const body = el("div", { class: "settings-body" }, [
    el("p", { class: "empty-note", text: "読み込み中…" }),
  ]);
  root.replaceChildren(el("div", { class: "screen" }, [header, body]));

  // フォーム要素（購読更新で入力中の内容を上書きしないよう、初回だけ値を入れる）
  let formBuilt = false;
  let roomTitleInput, roomDescInput, roomSettingInput;
  let myNameInput, myProfileInput, myIconPreview, notifyToggle;
  let pendingIcon = undefined; // undefined=変更なし, null=削除, string=新しいdata URL

  function buildForm() {
    roomTitleInput = el("input", {
      class: "field-input",
      type: "text",
      placeholder: "部屋のタイトル（未入力なら相手のキャラ名）",
      maxlength: "60",
    });
    roomDescInput = el("input", {
      class: "field-input",
      type: "text",
      placeholder: "簡単な説明（部屋一覧に1行表示）",
      maxlength: "80",
    });
    roomSettingInput = el("textarea", {
      class: "field-textarea",
      rows: "6",
      placeholder: "世界観・物語の設定など（自由に書けます）",
    });
    myNameInput = el("input", {
      class: "field-input",
      type: "text",
      placeholder: "キャラの名前",
      maxlength: "30",
    });
    myProfileInput = el("textarea", {
      class: "field-textarea",
      rows: "6",
      placeholder: "プロフィール（見た目・関係性・話し方など、まとめて自由に）",
    });
    myIconPreview = avatarImg(null, "avatar avatar-large");

    const iconFileInput = el("input", {
      type: "file",
      accept: "image/*",
      hidden: true,
    });
    iconFileInput.addEventListener("change", async () => {
      const file = iconFileInput.files?.[0];
      iconFileInput.value = "";
      if (!file) return;
      try {
        pendingIcon = await compressIconImage(file);
        myIconPreview.src = pendingIcon;
        formDirty = true;
        toast("アイコンを選択しました（保存で反映）");
      } catch (e) {
        toast(e.message || "画像の読み込みに失敗しました");
      }
    });

    notifyToggle = el("input", { type: "checkbox", class: "toggle-input" });
    notifyToggle.addEventListener("change", () => onNotifyToggle(notifyToggle.checked));

    const saveBtn = el("button", {
      class: "btn btn-primary btn-block",
      text: "保存する",
      onclick: () => save(saveBtn),
    });

    for (const input of [roomTitleInput, roomDescInput, roomSettingInput, myNameInput, myProfileInput]) {
      input.addEventListener("input", () => {
        formDirty = true;
      });
    }

    body.replaceChildren(
      section("部屋", [
        labeled("タイトル", roomTitleInput),
        labeled("簡単な説明", roomDescInput),
        labeled("設定（世界観・物語）", roomSettingInput),
        el("p", {
          class: "field-note",
          text: "部屋の設定は、あなたと相手の両方が編集できます。",
        }),
      ]),
      section("自分のキャラ", [
        el("div", { class: "icon-edit-row" }, [
          myIconPreview,
          el("div", { class: "icon-edit-actions" }, [
            el("button", {
              class: "btn btn-small",
              text: "アイコン画像を選ぶ",
              onclick: () => iconFileInput.click(),
            }),
            el("button", {
              class: "btn btn-small btn-ghost",
              text: "アイコンを消す",
              onclick: () => {
                pendingIcon = null;
                myIconPreview.src = "icons/silhouette.png";
                formDirty = true;
              },
            }),
            iconFileInput,
          ]),
        ]),
        labeled("名前", myNameInput),
        labeled("プロフィール", myProfileInput),
      ]),
      el("div", { id: "partner-section" }),
      section("通知", [
        el("label", { class: "toggle-row" }, [
          el("span", { text: "相手の発言を通知する（この部屋）" }),
          notifyToggle,
        ]),
        el("p", {
          class: "field-note",
          text: "iPhone では、Safari の共有ボタンから「ホーム画面に追加」して、そのアイコンから開いた場合だけ通知を受け取れます。",
        }),
      ]),
      el("div", { id: "code-section" }),
      saveBtn
    );
    formBuilt = true;
  }

  function section(title, children) {
    return el("section", { class: "settings-section" }, [
      el("h2", { class: "settings-heading", text: title }),
      ...children,
    ]);
  }
  function labeled(label, input) {
    return el("label", { class: "field" }, [
      el("span", { class: "field-label", text: label }),
      input,
    ]);
  }

  function syncForm() {
    if (!room) return;
    titleEl.textContent = roomDisplayTitle(room, members, user.uid);
    if (!formBuilt) buildForm();

    // 入力中（未保存の変更あり）は上書きしない
    if (!formDirty) {
      roomTitleInput.value = room.title || "";
      roomDescInput.value = room.description || "";
      roomSettingInput.value = room.setting || "";
      const me = members.get(user.uid) || {};
      myNameInput.value = me.characterName || "";
      myProfileInput.value = me.profile || "";
      if (pendingIcon === undefined) {
        myIconPreview.src =
          typeof me.icon === "string" && me.icon.startsWith("data:image/")
            ? me.icon
            : "icons/silhouette.png";
      }
      notifyToggle.checked = !!me.notify;
    }

    // 相手のキャラ（閲覧のみ）
    const partnerSection = body.querySelector("#partner-section");
    const partnerUid = partnerUidOf(room, user.uid);
    if (!partnerUid) {
      partnerSection.replaceChildren(
        section("相手のキャラ", [
          el("p", { class: "field-note", text: "まだ相手が参加していません。" }),
        ])
      );
    } else {
      const partner = members.get(partnerUid) || {};
      partnerSection.replaceChildren(
        section("相手のキャラ", [
          el("div", { class: "partner-profile" }, [
            avatarImg(partner.icon, "avatar avatar-large"),
            el("div", { class: "partner-profile-main" }, [
              el("div", {
                class: "partner-name",
                text: partner.characterName || "（名前未設定）",
              }),
              el("div", {
                class: "partner-profile-text",
                text: partner.profile || "（プロフィール未設定）",
              }),
            ]),
          ]),
        ])
      );
    }

    // ルームコード
    const codeSection = body.querySelector("#code-section");
    if (!partnerUid) {
      codeSection.replaceChildren(
        section("招待", [
          el("p", {
            class: "field-note",
            text: "このルームコードを友達に渡してください。相手が入るとコードは無効になります。",
          }),
          el("div", { class: "code-row" }, [
            el("span", { class: "room-code", text: room.code }),
            el("button", {
              class: "btn btn-small btn-primary",
              text: "コピー",
              onclick: async () => {
                const ok = await copyText(room.code);
                toast(ok ? "ルームコードをコピーしました" : "コピーできませんでした");
              },
            }),
          ]),
        ])
      );
    } else {
      codeSection.replaceChildren();
    }
  }

  async function save(saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = "保存中…";
    try {
      await updateDoc(doc(db, "rooms", roomId), {
        title: roomTitleInput.value.trim(),
        description: roomDescInput.value.trim(),
        setting: roomSettingInput.value,
      });
      const memberUpdate = {
        characterName: myNameInput.value.trim(),
        profile: myProfileInput.value,
      };
      if (pendingIcon !== undefined) memberUpdate.icon = pendingIcon;
      await updateDoc(doc(db, "rooms", roomId, "members", user.uid), memberUpdate);
      pendingIcon = undefined;
      formDirty = false;
      toast("保存しました");
    } catch (e) {
      console.error(e);
      toast("保存に失敗しました。通信環境を確認してください。");
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "保存する";
    }
  }

  async function onNotifyToggle(enabled) {
    if (enabled) {
      if (!("Notification" in window)) {
        toast("このブラウザは通知に対応していません");
        notifyToggle.checked = false;
        return;
      }
      // 許可リクエストはユーザー操作（タップ）の流れの中で行う
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast("通知が許可されませんでした。ブラウザの設定を確認してください。");
        notifyToggle.checked = false;
        return;
      }
      await storePushSubscriptionIfPossible(user);
    }
    try {
      await updateDoc(doc(db, "rooms", roomId, "members", user.uid), {
        notify: enabled,
      });
      toast(enabled ? "この部屋の通知をオンにしました" : "この部屋の通知をオフにしました");
    } catch (e) {
      console.error(e);
      toast("通知設定の保存に失敗しました");
      notifyToggle.checked = !enabled;
    }
  }

  cleanups.push(
    onSnapshot(doc(db, "rooms", roomId), (snap) => {
      if (!snap.exists()) {
        body.replaceChildren(
          el("p", { class: "empty-note", text: "この部屋は存在しないか、アクセスできません。" })
        );
        return;
      }
      room = { id: snap.id, ...snap.data() };
      syncForm();
    })
  );
  cleanups.push(
    onSnapshot(collection(db, "rooms", roomId, "members"), (snap) => {
      members = new Map(snap.docs.map((d) => [d.id, d.data()]));
      syncForm();
    })
  );

  return () => cleanups.forEach((fn) => fn());
}

/**
 * フェーズ2（アプリを閉じている時のプッシュ通知）に備えて、
 * VAPID 公開鍵が設定されていれば購読情報を保存しておく。
 * 鍵が未設定の間は何もしない。
 */
async function storePushSubscriptionIfPossible(user) {
  if (!VAPID_PUBLIC_KEY) return;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }
    await setDoc(
      doc(db, "users", user.uid),
      { pushSubscription: JSON.stringify(subscription.toJSON()) },
      { merge: true }
    );
  } catch (e) {
    console.warn("push subscription failed", e);
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}
