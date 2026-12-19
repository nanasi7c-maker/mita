// ログイン画面と認証まわり。
// Google ログインと、メールアドレス＋パスワード（新規登録／ログイン）に対応。

import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { auth, db } from "./firebase-init.js";
import { el, toast } from "./util.js";

const ERROR_MESSAGES = {
  "auth/invalid-email": "メールアドレスの形式が正しくありません。",
  "auth/missing-password": "パスワードを入力してください。",
  "auth/weak-password": "パスワードは6文字以上にしてください。",
  "auth/email-already-in-use": "このメールアドレスは既に登録されています。ログインしてください。",
  "auth/invalid-credential": "メールアドレスかパスワードが違います。",
  "auth/user-not-found": "このメールアドレスは登録されていません。",
  "auth/wrong-password": "パスワードが違います。",
  "auth/too-many-requests": "試行回数が多すぎます。しばらく待ってからお試しください。",
  "auth/popup-closed-by-user": "ログインがキャンセルされました。",
  "auth/unauthorized-domain":
    "このドメインは Firebase で許可されていません。README の手順6（承認済みドメイン）を確認してください。",
  "auth/operation-not-allowed":
    "このログイン方法が Firebase で有効になっていません。README の手順2を確認してください。",
};

export function authErrorMessage(error) {
  return (
    ERROR_MESSAGES[error?.code] ||
    `エラーが発生しました（${error?.code || error?.message || "不明"}）`
  );
}

/** ログイン直後に users/{uid} を用意する */
export async function ensureUserDoc(user) {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      displayName: user.displayName || (user.email ? user.email.split("@")[0] : ""),
      createdAt: serverTimestamp(),
    });
  }
}

export async function logout() {
  await signOut(auth);
  location.hash = "#/";
}

/** リダイレクトログイン（iPhone Safari 等）の結果を受け取る */
export async function handleRedirectResult() {
  try {
    await getRedirectResult(auth);
  } catch (e) {
    console.warn("redirect result error", e);
  }
}

export function renderLogin(root) {
  let mode = "login"; // 'login' | 'register'

  const emailInput = el("input", {
    class: "field-input",
    type: "email",
    autocomplete: "email",
    placeholder: "メールアドレス",
    inputmode: "email",
  });
  const passwordInput = el("input", {
    class: "field-input",
    type: "password",
    autocomplete: "current-password",
    placeholder: "パスワード（6文字以上）",
  });
  const submitBtn = el("button", { class: "btn btn-primary btn-block", text: "ログイン" });
  const toggleBtn = el("button", { class: "link-btn", text: "アカウントを新規作成する" });
  const resetBtn = el("button", { class: "link-btn", text: "パスワードを忘れた場合" });
  const errorBox = el("p", { class: "form-error", hidden: true });

  const setBusy = (busy) => {
    submitBtn.disabled = busy;
    submitBtn.textContent = busy
      ? "処理中…"
      : mode === "login"
        ? "ログイン"
        : "アカウントを作成";
  };
  const showError = (msg) => {
    errorBox.textContent = msg;
    errorBox.hidden = !msg;
  };

  toggleBtn.addEventListener("click", () => {
    mode = mode === "login" ? "register" : "login";
    passwordInput.autocomplete =
      mode === "login" ? "current-password" : "new-password";
    toggleBtn.textContent =
      mode === "login" ? "アカウントを新規作成する" : "既にアカウントがある方はこちら";
    resetBtn.hidden = mode !== "login";
    showError("");
    setBusy(false);
  });

  const submit = async () => {
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (!email || !password) {
      showError("メールアドレスとパスワードを入力してください。");
      return;
    }
    setBusy(true);
    showError("");
    try {
      if (mode === "register") {
        await createUserWithEmailAndPassword(auth, email, password);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
      // 成功したら onAuthStateChanged が画面を切り替える
    } catch (e) {
      showError(authErrorMessage(e));
      setBusy(false);
    }
  };
  submitBtn.addEventListener("click", submit);
  passwordInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") submit();
  });

  resetBtn.addEventListener("click", async () => {
    const email = emailInput.value.trim();
    if (!email) {
      showError("パスワード再設定メールを送るので、メールアドレスを入力してください。");
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      toast("パスワード再設定メールを送信しました");
      showError("");
    } catch (e) {
      showError(authErrorMessage(e));
    }
  });

  const googleBtn = el("button", { class: "btn btn-google btn-block" }, [
    el("span", { class: "google-g", text: "G" }),
    el("span", { text: "Google でログイン" }),
  ]);
  googleBtn.addEventListener("click", async () => {
    showError("");
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (e) {
      // iPhone Safari などポップアップが使えない環境ではリダイレクト方式に切り替える
      if (
        e?.code === "auth/popup-blocked" ||
        e?.code === "auth/operation-not-supported-in-this-environment"
      ) {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (e2) {
          showError(authErrorMessage(e2));
          return;
        }
      }
      showError(authErrorMessage(e));
    }
  });

  root.replaceChildren(
    el("div", { class: "login-screen" }, [
      el("div", { class: "login-card" }, [
        el("img", { class: "login-logo", src: "icons/icon-192.png", alt: "" }),
        el("h1", { class: "login-title", text: "mita" }),
        el("p", {
          class: "login-sub",
          text: "友達同士でキャラなりきりチャット",
        }),
        googleBtn,
        el("div", { class: "login-divider" }, [el("span", { text: "または" })]),
        emailInput,
        passwordInput,
        errorBox,
        submitBtn,
        el("div", { class: "login-links" }, [
          toggleBtn,
          resetBtn,
          el("a", { class: "link-btn", href: "help.html", text: "使い方" }),
        ]),
      ]),
    ])
  );
}
