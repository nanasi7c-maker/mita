// 部屋一覧画面（作成・コード参加もここから）。

import {
  collection,
  query,
  where,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "./firebase-init.js";
import { el, toast, openSheet, formatListTime, avatarImg, toDate } from "./util.js";
import {
  fetchMembers,
  partnerUidOf,
  roomDisplayTitle,
  createRoom,
  joinRoomByCode,
} from "./data.js";
import { logout } from "./auth.js";

/**
 * 部屋一覧を描画する。戻り値は購読解除関数。
 */
export function renderRoomList(root, user) {
  const listBox = el("div", { class: "room-list" }, [
    el("p", { class: "empty-note", text: "読み込み中…" }),
  ]);

  const header = el("header", { class: "app-header" }, [
    el("h1", { class: "app-title", text: "mita" }),
    el("div", { class: "header-actions" }, [
      el("button", {
        class: "btn btn-small btn-ghost",
        text: "コードで入る",
        onclick: () => openJoinSheet(user),
      }),
      el("button", {
        class: "btn btn-small btn-primary",
        text: "＋ 部屋を作る",
        onclick: () => openCreateSheet(user),
      }),
      el("a", {
        class: "btn btn-small btn-ghost",
        href: "help.html",
        text: "使い方",
      }),
      el("button", {
        class: "btn btn-small btn-ghost",
        text: "ログアウト",
        onclick: () => logout(),
      }),
    ]),
  ]);

  root.replaceChildren(el("div", { class: "screen" }, [header, listBox]));

  const q = query(
    collection(db, "rooms"),
    where("members", "array-contains", user.uid)
  );

  let renderToken = 0;
  const unsubscribe = onSnapshot(
    q,
    async (snap) => {
      const token = ++renderToken;
      const rooms = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      // 最終更新順（複合インデックスを避けるためクライアント側で並べ替え）
      rooms.sort(
        (a, b) => toDate(b.lastMessageAt).getTime() - toDate(a.lastMessageAt).getTime()
      );

      if (rooms.length === 0) {
        listBox.replaceChildren(
          el("div", { class: "empty-box" }, [
            el("p", { text: "まだ部屋がありません。" }),
            el("p", {
              class: "empty-sub",
              text: "「＋ 部屋を作る」で部屋を作ってコードを友達に渡すか、友達からもらったコードで入ってください。",
            }),
          ])
        );
        return;
      }

      // 相手のキャラ名・アイコンを取る（部屋数が少ない前提）
      const membersByRoom = new Map();
      await Promise.all(
        rooms.map(async (room) => {
          try {
            membersByRoom.set(room.id, await fetchMembers(room.id));
          } catch {
            membersByRoom.set(room.id, new Map());
          }
        })
      );
      if (token !== renderToken) return; // 古い描画を破棄

      listBox.replaceChildren(
        ...rooms.map((room) => roomRow(room, membersByRoom.get(room.id), user.uid))
      );
    },
    (error) => {
      console.error(error);
      listBox.replaceChildren(
        el("p", {
          class: "empty-note",
          text: "部屋一覧の読み込みに失敗しました。通信環境を確認してください。",
        })
      );
    }
  );

  return unsubscribe;
}

function roomRow(room, members, myUid) {
  const partnerUid = partnerUidOf(room, myUid);
  const partner = partnerUid ? members?.get(partnerUid) : null;
  const title = roomDisplayTitle(room, members, myUid);
  const preview = room.lastMessagePreview
    ? room.lastMessagePreview
    : partnerUid
      ? "まだ発言がありません"
      : `ルームコード: ${room.code}（相手の参加待ち）`;

  return el(
    "button",
    {
      class: "room-row",
      onclick: () => {
        location.hash = `#/room/${room.id}`;
      },
    },
    [
      avatarImg(partner?.icon, "avatar avatar-room"),
      el("div", { class: "room-row-main" }, [
        el("div", { class: "room-row-top" }, [
          el("span", { class: "room-row-title", text: title }),
          el("span", {
            class: "room-row-time",
            text: formatListTime(room.lastMessageAt),
          }),
        ]),
        room.description
          ? el("div", { class: "room-row-desc", text: room.description })
          : null,
        el("div", { class: "room-row-preview", text: preview }),
      ]),
    ]
  );
}

function openCreateSheet(user) {
  const titleInput = el("input", {
    class: "field-input",
    type: "text",
    placeholder: "部屋のタイトル（任意）",
    maxlength: "60",
  });
  const descInput = el("input", {
    class: "field-input",
    type: "text",
    placeholder: "簡単な説明（任意・一覧に1行表示）",
    maxlength: "80",
  });
  const createBtn = el("button", {
    class: "btn btn-primary btn-block",
    text: "部屋を作る",
  });

  openSheet((close) => {
    createBtn.addEventListener("click", async () => {
      createBtn.disabled = true;
      createBtn.textContent = "作成中…";
      try {
        const { roomId } = await createRoom(user, {
          title: titleInput.value,
          description: descInput.value,
        });
        close();
        location.hash = `#/room/${roomId}`;
      } catch (e) {
        toast(e.message || "部屋の作成に失敗しました");
        createBtn.disabled = false;
        createBtn.textContent = "部屋を作る";
      }
    });
    return el("div", { class: "sheet-body" }, [
      el("h2", { class: "sheet-title", text: "新しい部屋を作る" }),
      el("p", {
        class: "sheet-text",
        text: "部屋を作るとルームコードが発行されます。そのコードを友達に渡してください。",
      }),
      titleInput,
      descInput,
      createBtn,
    ]);
  });
}

function openJoinSheet(user) {
  const codeInput = el("input", {
    class: "field-input code-input",
    type: "text",
    placeholder: "ルームコード（6文字）",
    maxlength: "12",
    autocomplete: "off",
    autocapitalize: "characters",
  });
  const joinBtn = el("button", { class: "btn btn-primary btn-block", text: "入る" });
  const errorBox = el("p", { class: "form-error", hidden: true });

  openSheet((close) => {
    const submit = async () => {
      joinBtn.disabled = true;
      joinBtn.textContent = "確認中…";
      errorBox.hidden = true;
      try {
        const roomId = await joinRoomByCode(user, codeInput.value);
        close();
        location.hash = `#/room/${roomId}`;
      } catch (e) {
        errorBox.textContent = e.message || "参加に失敗しました。";
        errorBox.hidden = false;
        joinBtn.disabled = false;
        joinBtn.textContent = "入る";
      }
    };
    joinBtn.addEventListener("click", submit);
    codeInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submit();
    });
    setTimeout(() => codeInput.focus(), 50);
    return el("div", { class: "sheet-body" }, [
      el("h2", { class: "sheet-title", text: "ルームコードで入る" }),
      el("p", {
        class: "sheet-text",
        text: "友達からもらったルームコードを入力してください。",
      }),
      codeInput,
      errorBox,
      joinBtn,
    ]);
  });
}
