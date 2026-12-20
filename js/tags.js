// ============================================================
// mita 書式パーサ
//
// 送信された生テキスト（rawText）を、表示用セグメントの配列に変換します。
//
// 書式ルール:
//   @:            ナレーション（吹き出しなし、地の文として背景に直接表示）
//   @名前:        その話者の吹き出し（自分のキャラ／相手のキャラ／モブ）
//   タグなし      送信者自身のキャラの吹き出し
//   *…*           吹き出し内の地の文（斜体・薄色で表示）
//
// タグは行頭にある場合だけ有効です。
// タグで始まったセグメントは、空行が来るまで続きます。
// 空行のあとのタグなし行は、自分のキャラの吹き出しに戻ります。
// （地の文とセリフの間は空行で分ける、という書き方に合わせた仕様です）
// 自分のキャラの吹き出しの中の空行は、そのまま保持されます。
// ============================================================

// 行頭タグ: @ または ＠ で始まり、30文字以内に : または ： がある
const TAG_RE = /^[@＠]([^@＠:：\n]{0,30})[:：][ \t　]?(.*)$/;

/**
 * 生テキストをセグメント配列に変換する。
 * @param {string} rawText
 * @returns {Array<{type:'narration'|'bubble', speaker:string|null, text:string}>}
 *   speaker が null の吹き出しは「送信者自身のキャラ」を意味します。
 *   ナレーションの speaker は常に null です。
 */
export function parseMessage(rawText) {
  const text = String(rawText ?? "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const segments = [];
  let current = null; // 現在開いているセグメント
  let open = false; // 空行で閉じられていないか

  const startOwnBubble = () => {
    current = { type: "bubble", speaker: null, lines: [] };
    segments.push(current);
    open = true;
  };

  for (const line of lines) {
    const m = line.match(TAG_RE);
    if (m) {
      const name = m[1].trim();
      const rest = m[2];
      if (name === "") {
        current = { type: "narration", speaker: null, lines: [] };
      } else {
        current = { type: "bubble", speaker: name, lines: [] };
      }
      segments.push(current);
      open = true;
      if (rest !== "") current.lines.push(rest);
      continue;
    }

    if (line.trim() === "") {
      if (current && open) {
        if (current.type === "bubble" && current.speaker === null) {
          // 自キャラ吹き出しの中の空行は保持する
          current.lines.push("");
        } else {
          // ナレーション／名前付き吹き出しは空行で終了
          open = false;
        }
      }
      continue;
    }

    if (!current || !open) startOwnBubble();
    current.lines.push(line);
  }

  // 前後の空行を取り除き、空のセグメントを落とす
  const result = [];
  for (const seg of segments) {
    const ls = seg.lines.slice();
    while (ls.length && ls[0].trim() === "") ls.shift();
    while (ls.length && ls[ls.length - 1].trim() === "") ls.pop();
    if (ls.length === 0) continue;
    result.push({ type: seg.type, speaker: seg.speaker, text: ls.join("\n") });
  }
  return result;
}

/**
 * 吹き出し本文を「行 → スパン配列」に分解する。
 * *…* で囲まれた部分が地の文（stage: true）、
 * **…** で囲まれた部分が強調（bold: true）になります。
 * 閉じていない * はそのまま文字として扱います。
 * @param {string} text
 * @returns {Array<Array<{text:string, stage:boolean, bold:boolean}>>}
 */
export function splitStageDirections(text) {
  return String(text ?? "")
    .split("\n")
    .map((line) => {
      const spans = [];
      const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
      let last = 0;
      let m;
      while ((m = re.exec(line)) !== null) {
        if (m.index > last) {
          spans.push({ text: line.slice(last, m.index), stage: false, bold: false });
        }
        if (m[1] !== undefined) {
          spans.push({ text: m[1], stage: false, bold: true });
        } else {
          spans.push({ text: m[2], stage: true, bold: false });
        }
        last = m.index + m[0].length;
      }
      if (last < line.length) {
        spans.push({ text: line.slice(last), stage: false, bold: false });
      }
      if (spans.length === 0) spans.push({ text: "", stage: false, bold: false });
      return spans;
    });
}

/**
 * 部屋一覧のプレビュー用に、タグや * を取り除いた1行テキストを作る。
 * @param {string} rawText
 * @param {number} maxLen
 */
export function stripTagsForPreview(rawText, maxLen = 80) {
  const segments = parseMessage(rawText);
  const joined = segments
    .map((s) => s.text.replace(/\*/g, ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  if (joined.length <= maxLen) return joined;
  return joined.slice(0, maxLen) + "…";
}

/**
 * セグメントの話者が誰なのかを判定する。
 * @returns {'me'|'partner'|'mob'|'narration'}
 */
export function resolveSpeaker(segment, ctx) {
  if (segment.type === "narration") return "narration";
  const { senderIsMe, myName, partnerName } = ctx;
  const speaker = segment.speaker;
  if (speaker === null) return senderIsMe ? "me" : "partner";
  // 同名キャラ同士でも送信者側を優先する
  if (senderIsMe && myName && speaker === myName) return "me";
  if (!senderIsMe && partnerName && speaker === partnerName) return "partner";
  if (myName && speaker === myName) return "me";
  if (partnerName && speaker === partnerName) return "partner";
  return "mob";
}
