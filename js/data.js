// Firestore の読み書きヘルパー（部屋まわり）。

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  arrayUnion,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { generateRoomCode } from "./util.js";

/** 部屋のメンバー情報（キャラ名・プロフィール・アイコン等）を uid -> data の Map で返す */
export async function fetchMembers(roomId) {
  const snap = await getDocs(collection(db, "rooms", roomId, "members"));
  const map = new Map();
  snap.forEach((d) => map.set(d.id, d.data()));
  return map;
}

export function partnerUidOf(room, myUid) {
  return (room.members || []).find((uid) => uid !== myUid) || null;
}

/** 部屋一覧での表示タイトル（未設定なら相手のキャラ名、それも無ければ仮名） */
export function roomDisplayTitle(room, members, myUid) {
  if (room.title && room.title.trim()) return room.title.trim();
  const partnerUid = partnerUidOf(room, myUid);
  const partnerName = partnerUid ? members?.get(partnerUid)?.characterName : "";
  if (partnerName && partnerName.trim()) return partnerName.trim();
  if (!partnerUid) return "（相手の参加待ち）";
  return "（タイトル未設定）";
}

async function emptyMemberDoc(roomId, uid) {
  await setDoc(doc(db, "rooms", roomId, "members", uid), {
    characterName: "",
    profile: "",
    icon: null,
    notify: false,
    joinedAt: serverTimestamp(),
  });
}

/**
 * 部屋を作成する。戻り値は { roomId, code }。
 * セキュリティルールの都合で、部屋 → メンバー情報 → ルームコード の順に書く。
 */
export async function createRoom(user, { title = "", description = "" } = {}) {
  const roomRef = doc(collection(db, "rooms"));

  // 使われていないコードを探す
  let code = null;
  for (let i = 0; i < 10 && !code; i++) {
    const candidate = generateRoomCode();
    const existing = await getDoc(doc(db, "roomCodes", candidate));
    if (!existing.exists()) code = candidate;
  }
  if (!code) throw new Error("ルームコードの発行に失敗しました。もう一度お試しください。");

  await setDoc(roomRef, {
    title: title.trim(),
    description: description.trim(),
    setting: "",
    code,
    members: [user.uid],
    createdBy: user.uid,
    createdAt: serverTimestamp(),
    lastMessageAt: serverTimestamp(),
    lastMessagePreview: "",
  });
  await emptyMemberDoc(roomRef.id, user.uid);
  await setDoc(doc(db, "roomCodes", code), {
    roomId: roomRef.id,
    memberCount: 1,
  });
  return { roomId: roomRef.id, code };
}

/**
 * ルームコードで部屋に参加する。戻り値は roomId。
 * 失敗時は日本語メッセージ付きの Error を投げる。
 */
export async function joinRoomByCode(user, rawCode) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) throw new Error("ルームコードを入力してください。");

  const codeSnap = await getDoc(doc(db, "roomCodes", code));
  if (!codeSnap.exists()) {
    throw new Error("そのルームコードの部屋は見つかりませんでした。コードを確認してください。");
  }
  const { roomId, memberCount } = codeSnap.data();

  // 既にメンバーならそのまま入る（部屋ドキュメントが読めるかで判定）
  let alreadyMember = false;
  try {
    const roomSnap = await getDoc(doc(db, "rooms", roomId));
    alreadyMember =
      roomSnap.exists() && (roomSnap.data().members || []).includes(user.uid);
  } catch {
    alreadyMember = false; // 読めない = まだメンバーではない
  }
  if (alreadyMember) return roomId;

  if (memberCount >= 2) {
    throw new Error("この部屋は既に2人で埋まっています。");
  }

  try {
    await updateDoc(doc(db, "rooms", roomId), {
      members: arrayUnion(user.uid),
    });
  } catch {
    throw new Error("部屋への参加に失敗しました。既に埋まっている可能性があります。");
  }
  await emptyMemberDoc(roomId, user.uid);
  // コードを無効化（2人埋まったら使えなくする）
  await updateDoc(doc(db, "roomCodes", code), { memberCount: 2 }).catch(() => {});
  return roomId;
}
