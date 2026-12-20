// チャット画面。
// - Firestore リスナーでリアルタイム表示
// - 書式タグ（@: / @名前: / *…*）の描画
// - 自分の発言の編集・削除
// - 下書き自動保存、＊ボタン
// - 相手の発言時のアプリ内通知（タブが裏にある時）

import {
  collection,
  doc,
  query,
  orderBy,
  limitToLast,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { db } from "./firebase-init.js";
import {
  el,
  toast,
  openSheet,
  confirmSheet,
  copyText,
  avatarImg,
  formatTime,
  formatDayLabel,
  toDate,
} from "./util.js";
import {
  parseMessage,
  splitStageDirections,
  stripTagsForPreview,
  resolveSpeaker,
} from "./tags.js";
import { partnerUidOf, roomDisplayTitle } from "./data.js";
import { requestPartnerPush, syncPushSubscription } from "./push.js";

export function renderChat(root, user, roomId) {
  const cleanups = [];
  let room = null;
  let members = new Map();
  let messages = [];
  let firstMessagesLoaded = false;
  let knownMessageIds = new Set();

  // ---------- 画面の骨格 ----------
  const titleEl = el("div", { class: "chat-title", text: "読み込み中…" });
  const header = el("header", { class: "app-header chat-header" }, [
    el("button", {
      class: "btn btn-small btn-ghost",
      text: "‹ 一覧",
      onclick: () => {
        location.hash = "#/";
      },
    }),
    titleEl,
    el("button", {
      class: "btn btn-small btn-ghost",
      text: "設定",
      onclick: () => {
        location.hash = `#/room/${roomId}/settings`;
      },
    }),
  ]);

  const bannerBox = el("div", { class: "banner-box" });
  const messageList = el("div", { class: "message-list" }, [
    el("p", { class: "empty-note", text: "読み込み中…" }),
  ]);

  const textarea = el("textarea", {
    class: "chat-input",
    rows: "1",
    placeholder: "メッセージを入力",
    "aria-label": "メッセージ入力",
  });
  const starBtn = el("button", {
    class: "btn btn-icon",
    text: "＊",
    title: "* を挿入（地の文）",
    "aria-label": "* を挿入",
    type: "button",
  });
  const sendBtn = el("button", {
    class: "btn btn-send",
    text: "▶",
    title: "送信",
    "aria-label": "送信",
    type: "button",
  });
  const inputBar = el("div", { class: "input-bar" }, [textarea, starBtn, sendBtn]);

  root.replaceChildren(
    el("div", { class: "screen chat-screen" }, [header, bannerBox, messageList, inputBar])
  );

  // ---------- 下書き自動保存 ----------
  const draftKey = `mita-draft-${roomId}`;
  textarea.value = localStorage.getItem(draftKey) || "";
  const autoGrow = () => {
    textarea.style.height = "auto";
    textarea.style.height = Math.min(textarea.scrollHeight, window.innerHeight * 0.4) + "px";
  };
  textarea.addEventListener("input", () => {
    localStorage.setItem(draftKey, textarea.value);
    autoGrow();
  });
  requestAnimationFrame(autoGrow);

  // ＊ボタン: モバイルキーボードを閉じずに * を挿入する
  const insertStar = () => {
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? start;
    const value = textarea.value;
    if (end > start) {
      // 選択範囲を *…* で囲む
      textarea.value = value.slice(0, start) + "*" + value.slice(start, end) + "*" + value.slice(end);
      textarea.setSelectionRange(end + 2, end + 2);
    } else {
      textarea.value = value.slice(0, start) + "*" + value.slice(end);
      textarea.setSelectionRange(start + 1, start + 1);
    }
    textarea.focus();
    localStorage.setItem(draftKey, textarea.value);
    autoGrow();
  };
  for (const eventName of ["touchstart", "mousedown"]) {
    starBtn.addEventListener(
      eventName,
      (e) => {
        e.preventDefault(); // フォーカスを奪わない＝キーボードを閉じない
        insertStar();
      },
      { passive: false }
    );
  }

  // ---------- 送信 ----------
  let sending = false;
  const send = async () => {
    const rawText = textarea.value.trim();
    if (!rawText || sending) return;
    sending = true;
    sendBtn.disabled = true;
    try {
      await addDoc(collection(db, "rooms", roomId, "messages"), {
        senderUid: user.uid,
        rawText,
        createdAt: serverTimestamp(),
        editedAt: null,
      });
      await updateDoc(doc(db, "rooms", roomId), {
        lastMessageAt: serverTimestamp(),
        lastMessagePreview: stripTagsForPreview(rawText),
      }).catch(() => {});
      textarea.value = "";
      localStorage.removeItem(draftKey);
      autoGrow();
      textarea.focus();
      // 相手がアプリを閉じていても届くよう、送信係に通知を依頼する
      // （結果は待たない。失敗しても送信自体には影響しない）
      requestPartnerPush(
        user,
        roomId,
        myMember().characterName || room?.title || "mita",
        stripTagsForPreview(rawText, 60)
      );
    } catch (e) {
      console.error(e);
      toast("送信に失敗しました。通信環境を確認してください。");
    } finally {
      sending = false;
      sendBtn.disabled = false;
    }
  };
  sendBtn.addEventListener("click", send);
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      send();
    }
  });

  // ---------- 描画 ----------
  const myMember = () => members.get(user.uid) || {};
  const partnerMember = () => {
    const uid = room ? partnerUidOf(room, user.uid) : null;
    return uid ? members.get(uid) || {} : null;
  };

  function renderHeaderAndBanners() {
    if (!room) return;
    titleEl.textContent = roomDisplayTitle(room, members, user.uid);
    document.title = `${titleEl.textContent} | mita`;

    const banners = [];
    const partnerUid = partnerUidOf(room, user.uid);
    if (!partnerUid) {
      banners.push(
        el("div", { class: "banner" }, [
          el("div", { class: "banner-text" }, [
            el("div", { text: "相手の参加待ちです。このルームコードを友達に渡してください。" }),
            el("div", { class: "room-code", text: room.code }),
          ]),
          el("button", {
            class: "btn btn-small btn-primary",
            text: "コードをコピー",
            onclick: async () => {
              const ok = await copyText(room.code);
              toast(ok ? "ルームコードをコピーしました" : "コピーできませんでした");
            },
          }),
        ])
      );
    }
    if (!myMember().characterName) {
      banners.push(
        el("div", { class: "banner banner-soft" }, [
          el("div", {
            class: "banner-text",
            text: "自分のキャラ名がまだ未設定です。設定画面で名前・プロフィール・アイコンを決められます。",
          }),
          el("button", {
            class: "btn btn-small btn-ghost",
            text: "設定へ",
            onclick: () => {
              location.hash = `#/room/${roomId}/settings`;
            },
          }),
        ])
      );
    }
    bannerBox.replaceChildren(...banners);
  }

  function nearBottom() {
    return (
      messageList.scrollHeight - messageList.scrollTop - messageList.clientHeight < 160
    );
  }
  function scrollToBottom() {
    messageList.scrollTop = messageList.scrollHeight;
  }

  function renderMessages() {
    const stick = nearBottom() || !firstMessagesLoaded;
    const myName = myMember().characterName || "";
    const partner = partnerMember();
    const partnerName = partner?.characterName || "";

    if (messages.length === 0) {
      messageList.replaceChildren(
        el("div", { class: "empty-box" }, [
          el("p", { text: "まだ発言がありません。" }),
          el("p", {
            class: "empty-sub",
            text: "そのまま書けば自分のキャラの吹き出し、@: でナレーション、@名前: でモブの吹き出しになります。*…* は地の文です。",
          }),
        ])
      );
      return;
    }

    const nodes = [];
    let lastDay = "";
    for (const msg of messages) {
      const day = formatDayLabel(msg.createdAt);
      if (day !== lastDay) {
        lastDay = day;
        nodes.push(el("div", { class: "day-separator", text: day }));
      }
      nodes.push(renderMessage(msg, { myName, partnerName, partner }));
    }
    messageList.replaceChildren(...nodes);
    if (stick) scrollToBottom();
  }

  function renderMessage(msg, { myName, partnerName, partner }) {
    const senderIsMe = msg.senderUid === user.uid;
    const segments = parseMessage(msg.rawText);
    const group = el("div", { class: "message-group" });

    for (const segment of segments) {
      const who = resolveSpeaker(segment, { senderIsMe, myName, partnerName });
      if (who === "narration") {
        group.append(
          el("div", { class: "narration" }, renderLines(segment.text, true))
        );
        continue;
      }
      const isMe = who === "me";
      const displayName =
        who === "me"
          ? myName || "（名前未設定）"
          : who === "partner"
            ? partnerName || "（名前未設定）"
            : segment.speaker;
      const icon = who === "partner" ? partner?.icon : who === "me" ? myMember().icon : null;

      const bubble = el(
        "div",
        { class: `bubble ${isMe ? "bubble-me" : "bubble-other"}` },
        renderLines(segment.text, true)
      );
      const col = el("div", { class: "msg-col" }, [
        el("div", { class: "speaker-name", text: displayName }),
        bubble,
      ]);
      group.append(
        el("div", { class: `msg-row ${isMe ? "row-me" : "row-other"}` },
          isMe ? [col, avatarImg(icon, "avatar")] : [avatarImg(icon, "avatar"), col])
      );
    }

    // 時刻・編集済み・自分の発言メニュー
    const footer = el("div", {
      class: `message-footer ${senderIsMe ? "footer-me" : "footer-other"}`,
    }, [
      el("span", { class: "message-time", text: formatTime(msg.createdAt) }),
      msg.editedAt
        ? el("span", { class: "message-edited", text: "（編集済み）" })
        : null,
      senderIsMe
        ? el("button", {
            class: "btn btn-menu",
            text: "…",
            title: "編集・削除",
            "aria-label": "編集・削除",
            onclick: () => openMessageMenu(msg),
          })
        : null,
    ]);
    group.append(footer);
    return group;
  }

  function renderLines(text, withStage) {
    const lines = withStage
      ? splitStageDirections(text)
      : text.split("\n").map((line) => [{ text: line, stage: false }]);
    return lines.map((spans) => {
      const isEmpty = spans.every((s) => s.text === "");
      return el(
        "div",
        { class: isEmpty ? "msg-line msg-line-empty" : "msg-line" },
        spans.map((span) =>
          span.bold
            ? el("span", { class: "emphasis", text: span.text })
            : span.stage
              ? el("span", { class: "stage-direction", text: span.text })
              : document.createTextNode(span.text)
        )
      );
    });
  }

  function openMessageMenu(msg) {
    openSheet((close) =>
      el("div", { class: "sheet-body" }, [
        el("h2", { class: "sheet-title", text: "自分の発言" }),
        el("button", {
          class: "btn btn-block",
          text: "編集する",
          onclick: () => {
            close();
            openEditSheet(msg);
          },
        }),
        el("button", {
          class: "btn btn-block btn-danger-ghost",
          text: "削除する",
          onclick: async () => {
            close();
            const ok = await confirmSheet({
              title: "この発言を削除しますか？",
              body: "削除すると元に戻せません。",
              okLabel: "削除する",
              danger: true,
            });
            if (!ok) return;
            try {
              await deleteDoc(doc(db, "rooms", roomId, "messages", msg.id));
              toast("削除しました");
            } catch (e) {
              console.error(e);
              toast("削除に失敗しました");
            }
          },
        }),
      ])
    );
  }

  function openEditSheet(msg) {
    const editArea = el("textarea", { class: "field-textarea", rows: "6" });
    editArea.value = msg.rawText;
    const saveBtn = el("button", { class: "btn btn-primary btn-block", text: "保存する" });
    openSheet((close) => {
      saveBtn.addEventListener("click", async () => {
        const rawText = editArea.value.trim();
        if (!rawText) {
          toast("空の発言にはできません。削除してください。");
          return;
        }
        saveBtn.disabled = true;
        try {
          await updateDoc(doc(db, "rooms", roomId, "messages", msg.id), {
            rawText,
            editedAt: serverTimestamp(),
          });
          // 最新の発言なら一覧プレビューも更新
          if (messages.length && messages[messages.length - 1].id === msg.id) {
            await updateDoc(doc(db, "rooms", roomId), {
              lastMessagePreview: stripTagsForPreview(rawText),
            }).catch(() => {});
          }
          close();
          toast("編集しました");
        } catch (e) {
          console.error(e);
          toast("編集に失敗しました");
          saveBtn.disabled = false;
        }
      });
      return el("div", { class: "sheet-body" }, [
        el("h2", { class: "sheet-title", text: "発言を編集" }),
        editArea,
        saveBtn,
      ]);
    });
    setTimeout(() => editArea.focus(), 50);
  }

  // ---------- 購読 ----------
  cleanups.push(
    onSnapshot(
      doc(db, "rooms", roomId),
      (snap) => {
        if (!snap.exists()) {
          titleEl.textContent = "部屋が見つかりません";
          messageList.replaceChildren(
            el("p", { class: "empty-note", text: "この部屋は存在しないか、アクセスできません。" })
          );
          return;
        }
        room = { id: snap.id, ...snap.data() };
        renderHeaderAndBanners();
        renderMessages();
      },
      (error) => {
        console.error(error);
        titleEl.textContent = "読み込みエラー";
      }
    )
  );

  cleanups.push(
    onSnapshot(collection(db, "rooms", roomId, "members"), (snap) => {
      members = new Map(snap.docs.map((d) => [d.id, d.data()]));
      renderHeaderAndBanners();
      renderMessages();
      // 通知オンなのに購読情報が無い/変わっていたら静かに直す
      syncPushSubscription(roomId, user, members.get(user.uid));
    })
  );

  const messagesQuery = query(
    collection(db, "rooms", roomId, "messages"),
    orderBy("createdAt", "asc"),
    limitToLast(300)
  );
  cleanups.push(
    onSnapshot(messagesQuery, (snap) => {
      const isFirst = !firstMessagesLoaded;
      messages = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      // 相手の新しい発言をアプリ内通知（タブが裏にある時だけ）
      if (!isFirst) {
        for (const change of snap.docChanges()) {
          if (change.type !== "added") continue;
          const data = change.doc.data();
          if (data.senderUid === user.uid) continue;
          if (knownMessageIds.has(change.doc.id)) continue;
          maybeNotify(data);
        }
      }
      knownMessageIds = new Set(messages.map((m) => m.id));
      firstMessagesLoaded = true;
      renderMessages();
    })
  );

  function maybeNotify(data) {
    if (!myMember().notify) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    if (!document.hidden && document.hasFocus()) return;
    const partner = partnerMember();
    const title =
      partner?.characterName ||
      (room ? roomDisplayTitle(room, members, user.uid) : "mita");
    const options = {
      body: stripTagsForPreview(data.rawText, 80),
      icon: "icons/icon-192.png",
      tag: `mita-${roomId}`,
      data: { url: `./#/room/${roomId}` },
    };
    // モバイルでは Notification コンストラクタが使えない場合があるため
    // サービスワーカー経由を優先する
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready
        .then((registration) => registration.showNotification(title, options))
        .catch((e) => console.warn("notification failed", e));
      return;
    }
    try {
      const n = new Notification(title, options);
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch (e) {
      console.warn("notification failed", e);
    }
  }

  return () => {
    cleanups.forEach((fn) => fn());
    document.title = "mita";
  };
}
