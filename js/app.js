// mita の入口。認証状態と URL ハッシュで画面を切り替える。
//   #/                      部屋一覧（未ログインならログイン画面）
//   #/room/{roomId}         チャット
//   #/room/{roomId}/settings 部屋の設定

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { isConfigured, auth } from "./firebase-init.js";
import { el } from "./util.js";
import { renderLogin, ensureUserDoc, handleRedirectResult } from "./auth.js";
import { renderRoomList } from "./rooms.js";
import { renderChat } from "./chat.js";
import { renderRoomSettings } from "./settings.js";

const root = document.getElementById("app");
let currentUser = null;
let cleanup = null;

function setScreen(renderFn) {
  if (cleanup) {
    try { cleanup(); } catch { /* ignore */ }
    cleanup = null;
  }
  cleanup = renderFn() || null;
  window.scrollTo(0, 0);
}

function route() {
  if (!isConfigured) {
    setScreen(() => renderSetupNeeded(root));
    return;
  }
  if (!currentUser) {
    setScreen(() => renderLogin(root));
    return;
  }
  const hash = location.hash || "#/";
  const roomMatch = hash.match(/^#\/room\/([^/]+)(\/settings)?$/);
  if (roomMatch) {
    const roomId = decodeURIComponent(roomMatch[1]);
    if (roomMatch[2]) {
      setScreen(() => renderRoomSettings(root, currentUser, roomId));
    } else {
      setScreen(() => renderChat(root, currentUser, roomId));
    }
    return;
  }
  setScreen(() => renderRoomList(root, currentUser));
}

function renderSetupNeeded(rootEl) {
  rootEl.replaceChildren(
    el("div", { class: "login-screen" }, [
      el("div", { class: "login-card setup-card" }, [
        el("img", { class: "login-logo", src: "icons/icon-192.png", alt: "" }),
        el("h1", { class: "login-title", text: "mita" }),
        el("h2", { class: "setup-heading", text: "セットアップが必要です" }),
        el("p", {
          class: "setup-text",
          text: "Firebase の設定がまだ入っていません。README.md の手順に沿って Firebase プロジェクトを作成し、js/firebase-config.js に設定値を貼ってください。",
        }),
        el("ol", { class: "setup-steps" }, [
          el("li", { text: "Firebase プロジェクトを作成" }),
          el("li", { text: "Authentication で Google とメール／パスワードを有効化" }),
          el("li", { text: "Firestore データベースを作成し、firestore.rules を貼る" }),
          el("li", { text: "ウェブアプリを登録して、設定値を js/firebase-config.js に貼る" }),
        ]),
      ]),
    ])
  );
}

// サービスワーカー登録（PWA / プッシュ通知用）
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((e) => {
      console.warn("service worker registration failed", e);
    });
  });
}

// アプリを開いたらアイコンのバッジを消す
function clearBadge() {
  try {
    if ("clearAppBadge" in navigator) navigator.clearAppBadge().catch(() => {});
  } catch { /* ignore */ }
  if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: "clear-badge" });
  }
}
clearBadge();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") clearBadge();
});

if (isConfigured) {
  handleRedirectResult();
  onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (user) {
      try {
        await ensureUserDoc(user);
      } catch (e) {
        console.warn("ensureUserDoc failed", e);
      }
    }
    route();
  });
  window.addEventListener("hashchange", route);
  // 認証状態が確定するまでの表示
  root.replaceChildren(
    el("div", { class: "login-screen" }, [
      el("p", { class: "empty-note", text: "読み込み中…" }),
    ])
  );
} else {
  route();
}
