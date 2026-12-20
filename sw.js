// mita サービスワーカー
// - アプリ本体（HTML/CSS/JS/アイコン）をキャッシュして、ホーム画面から
//   アプリのように起動できるようにする
// - プッシュ通知の受信口（送信係 Worker から送られてくる）

const CACHE_NAME = "mita-shell-v8";
const BADGE_CACHE = "mita-badge";
const APP_SHELL = [
  "./",
  "./index.html",
  "./help.html",
  "./manifest.json",
  "./css/style.css",
  "./js/app.js",
  "./js/auth.js",
  "./js/chat.js",
  "./js/data.js",
  "./js/push.js",
  "./js/firebase-config.js",
  "./js/firebase-init.js",
  "./js/rooms.js",
  "./js/settings.js",
  "./js/tags.js",
  "./js/util.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-180.png",
  "./icons/silhouette.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== BADGE_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // 自サイト以外（Firebase API 等）はキャッシュせず素通し
  if (url.origin !== self.location.origin) return;
  if (event.request.method !== "GET") return;

  // ネットワーク優先、失敗したらキャッシュ（更新がすぐ反映されるように）
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() =>
        caches.match(event.request).then(
          (cached) => cached || caches.match("./index.html")
        )
      )
  );
});

// アイコンのバッジ（未読数）。iOSは自動で数えてくれないので、
// プッシュ受信のたびに自分で増やし、アプリを開いたら消す。
async function getBadgeCount() {
  try {
    const cache = await caches.open(BADGE_CACHE);
    const res = await cache.match("./__badge_count");
    if (!res) return 0;
    return parseInt(await res.text(), 10) || 0;
  } catch {
    return 0;
  }
}

async function setBadgeCount(n) {
  try {
    const cache = await caches.open(BADGE_CACHE);
    await cache.put("./__badge_count", new Response(String(n)));
  } catch { /* ignore */ }
  try {
    if ("setAppBadge" in self.navigator) {
      if (n > 0) await self.navigator.setAppBadge(n);
      else await self.navigator.clearAppBadge();
    }
  } catch { /* ignore */ }
}

async function clearBadge() {
  await setBadgeCount(0);
}

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear-badge") {
    event.waitUntil(clearBadge());
  }
});

// 送信係 Worker から送られたプッシュ通知を表示する
// ペイロード想定: { "title": "キャラ名", "body": "発言プレビュー", "url": "./#/room/xxxx" }
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "mita";
  const options = {
    body: data.body || "新しい発言があります",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: data.tag || "mita-message",
    data: { url: data.url || "./" },
  };
  event.waitUntil(
    (async () => {
      const count = (await getBadgeCount()) + 1;
      await setBadgeCount(count);
      await self.registration.showNotification(title, options);
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clearBadge());
  const targetUrl = new URL(
    event.notification.data?.url || "./",
    self.registration.scope
  ).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if (client.url === targetUrl && "focus" in client) return client.focus();
        }
        if (clients.length > 0 && "focus" in clients[0]) {
          return clients[0]
            .navigate(targetUrl)
            .catch(() => {})
            .then(() => clients[0].focus());
        }
        return self.clients.openWindow(targetUrl);
      })
  );
});
