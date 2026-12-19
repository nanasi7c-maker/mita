// Firebase の初期化。
// js/firebase-config.js が未設定（プレースホルダのまま）の場合は
// isConfigured = false になり、アプリは設定案内画面を表示します。

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

export const isConfigured =
  typeof firebaseConfig.apiKey === "string" &&
  !firebaseConfig.apiKey.startsWith("YOUR_") &&
  typeof firebaseConfig.projectId === "string" &&
  !firebaseConfig.projectId.startsWith("YOUR_");

let app = null;
let auth = null;
let db = null;

if (isConfigured) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

export { app, auth, db };
