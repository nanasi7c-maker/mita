// ============================================================
// ★★★ ここに Firebase の設定を貼ってください ★★★
// ============================================================
//
// Firebase コンソール（https://console.firebase.google.com/）で
// 「ウェブアプリ」を登録すると、下のような設定値が表示されます。
//
//   const firebaseConfig = {
//     apiKey: "AIzaSy....................",
//     authDomain: "mita-xxxxx.firebaseapp.com",
//     projectId: "mita-xxxxx",
//     storageBucket: "mita-xxxxx.firebasestorage.app",
//     messagingSenderId: "123456789012",
//     appId: "1:123456789012:web:abcdef0123456789"
//   };
//
// その値を、下の YOUR_... の部分と置き換えてください。
// （手順の詳しい説明は README.md を見てください）
//
// ※ この設定値は「公開しても問題ない」種類のものです。
//    データを守っているのは firestore.rules の方なので、
//    GitHub にそのまま上げて大丈夫です。
// ============================================================

export const firebaseConfig = {
  apiKey: "AIzaSyA-ZwRstJP9psSCm6FIfcZvvNLNcDUwldo",
  authDomain: "mita-ec035.firebaseapp.com",
  projectId: "mita-ec035",
  storageBucket: "mita-ec035.firebasestorage.app",
  messagingSenderId: "673007423002",
  appId: "1:673007423002:web:9835c10bf247086ee08ba3",
  measurementId: "G-2VFY942NFF",
};

// ============================================================
// Web プッシュ通知用の VAPID 公開鍵
// ============================================================
// アプリを閉じている時にも通知を届けるための鍵です（公開して問題ありません）。
// 対応する秘密鍵は送信係（Cloudflare Worker）のシークレットに入っています。
export const VAPID_PUBLIC_KEY =
  "BONSBcTeVOXuJ13hDC0dkUsAkXCTYVIX6xvOoZbX9kaNGnWcSCwgQbvdWSTTpjiMqDZN1kCOdLYEHNsYR5UaYm0";

// ============================================================
// プッシュ通知の送信係（Cloudflare Worker）の URL
// ============================================================
// ★ Cloudflare に送信係をデプロイしたら、その URL
//   （https://〜.workers.dev）をここに入れてください。
//   プレースホルダの間は、閉じている時の通知だけが無効になります
//   （アプリを開いている間の通知は今まで通り動きます）。
export const PUSH_WORKER_URL = "https://mita-push.nanasi7c.workers.dev";
