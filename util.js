// 共通ユーティリティ。
// ユーザーが入力した文字列は、必ず textContent 経由で表示します
// （innerHTML に直接入れないことで、スクリプト混入を防ぎます）。

/**
 * 要素を作る小さなヘルパー。
 * el('div', { class: 'foo', text: 'こんにちは' }, [子要素...])
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === "dataset") {
      Object.assign(node.dataset, value);
    } else {
      node.setAttribute(key, value === true ? "" : String(value));
    }
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

let toastTimer = null;
export function toast(message) {
  let box = document.getElementById("toast");
  if (!box) {
    box = el("div", { id: "toast", class: "toast", role: "status" });
    document.body.append(box);
  }
  box.textContent = message;
  box.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), 2600);
}

/**
 * モーダル（下から出るシート）を開く。
 * build(close) が中身の要素を返してください。
 */
export function openSheet(build) {
  const overlay = el("div", { class: "sheet-overlay" });
  const sheet = el("div", { class: "sheet", role: "dialog", "aria-modal": "true" });
  const close = () => overlay.remove();
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  sheet.append(build(close));
  overlay.append(sheet);
  document.body.append(overlay);
  return close;
}

export function confirmSheet({ title, body, okLabel = "OK", danger = false }) {
  return new Promise((resolve) => {
    openSheet((close) =>
      el("div", { class: "sheet-body" }, [
        el("h2", { class: "sheet-title", text: title }),
        body ? el("p", { class: "sheet-text", text: body }) : null,
        el("div", { class: "sheet-actions" }, [
          el("button", {
            class: "btn btn-ghost",
            text: "キャンセル",
            onclick: () => { close(); resolve(false); },
          }),
          el("button", {
            class: "btn " + (danger ? "btn-danger" : "btn-primary"),
            text: okLabel,
            onclick: () => { close(); resolve(true); },
          }),
        ]),
      ])
    );
  });
}

/** Firestore Timestamp / Date / null を Date に変換（送信直後の null は現在時刻扱い） */
export function toDate(value) {
  if (!value) return new Date();
  if (value instanceof Date) return value;
  if (typeof value.toDate === "function") return value.toDate();
  return new Date(value);
}

export function formatTime(value) {
  const d = toDate(value);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function formatDayLabel(value) {
  const d = toDate(value);
  const now = new Date();
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, now)) return "今日";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return "昨日";
  const week = ["日", "月", "火", "水", "木", "金", "土"];
  return `${d.getMonth() + 1}月${d.getDate()}日（${week[d.getDay()]}）`;
}

export function formatListTime(value) {
  const d = toDate(value);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return formatTime(d);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** ルームコード生成（紛らわしい文字 0 O 1 l I を除いた6文字） */
export function generateRoomCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const buf = new Uint32Array(6);
  crypto.getRandomValues(buf);
  return [...buf].map((n) => chars[n % chars.length]).join("");
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 古いブラウザ向けフォールバック
    const ta = el("textarea", { class: "copy-fallback" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

/**
 * アイコン画像を最大256pxのJPEGに圧縮して data URL にする。
 * Firebase Storage（有料プラン必須）を使わず、Firestore に直接保存するため。
 * 200KB を超える場合は品質を下げて再試行する。
 */
export async function compressIconImage(file) {
  const bitmap = await createImageBitmap(file).catch(() => null);
  let source = bitmap;
  if (!source) {
    // createImageBitmap が使えない環境向け
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }
  const srcW = source.width;
  const srcH = source.height;
  const side = Math.min(srcW, srcH);
  const sx = (srcW - side) / 2;
  const sy = (srcH - side) / 2;
  const size = Math.min(256, side);

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#2a2a30";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);
  if (bitmap && bitmap.close) bitmap.close();

  let quality = 0.8;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (dataUrl.length > 200 * 1024 && quality > 0.3) {
    quality -= 0.15;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  if (dataUrl.length > 200 * 1024) {
    throw new Error("画像が大きすぎます。別の画像を選んでください。");
  }
  return dataUrl;
}

/** アイコン表示用の img 要素（未設定ならシルエット） */
export function avatarImg(iconDataUrl, className = "avatar") {
  const src =
    typeof iconDataUrl === "string" && iconDataUrl.startsWith("data:image/")
      ? iconDataUrl
      : "icons/silhouette.png";
  return el("img", { class: className, src, alt: "", loading: "lazy" });
}
