#!/usr/bin/env node
/**
 * SYNTHETIC_FIXTURE generator for manual long-history review (#50).
 *
 * Writes a deterministic, entirely fabricated LINE-style export so a reviewer
 * can check that the four-file preview is complete and usable with long
 * histories, long lines, multiline messages and mixed scripts. The output is
 * written under benchmark-output/ (git-ignored) by default and must never be
 * committed or replaced with a real chat.
 *
 * Usage:
 *   node scripts/generate-synthetic-long-chat.mjs [--messages 2000] [--out path]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const total = Number(option("messages", "2000"));
if (!Number.isInteger(total) || total < 10 || total > 200_000) {
  console.error("--messages must be an integer between 10 and 200000");
  process.exit(1);
}
const out = option("out", "benchmark-output/SYNTHETIC_FIXTURE-long-review.txt");

const MARKERS = {
  first: "SYNTHETIC_LONG_REVIEW_FIRST_MESSAGE",
  last: "SYNTHETIC_LONG_REVIEW_LAST_MESSAGE",
  longLineTail: "SYNTHETIC_LONG_LINE_TAIL",
  multilineTail: "SYNTHETIC_MULTILINE_TAIL",
  checkpoint: "SYNTHETIC_CHECKPOINT_",
};

// Small deterministic PRNG so every run produces byte-identical output.
let seed = 0x5eed1234;
function random() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x1_0000_0000;
}
const pick = list => list[Math.floor(random() * list.length)];

const speakers = ["Synthetic Person One", "Synthetic Person Two"];
const phrases = [
  "おはよう、今日の予定どうする？",
  "了解！あとで確認するね",
  "昨日の話の続きなんだけど、もう少し考えたい",
  "それはちょっと違う気がする…",
  "ごめん、言い方がきつかったかも",
  "大丈夫だよ、気にしてない",
  "Sounds good, let's talk later tonight.",
  "I think we should split this into two steps.",
  "好啊，我們週末再聊。",
  "這個想法不錯，但需要更多時間。",
  "좋아요, 나중에 다시 얘기해요.",
  "絵文字テスト 🌱🍙🚃✨👍🏽👨‍👩‍👧",
  "結合文字テスト: が が é é",
  "全角ＡＢＣ１２３と半角ABC123の混在",
  "長音ーーーーーと記号「」『』（）【】の確認",
  "参考: https://www.example.test/articles/synthetic-topic",
];
const placeholders = ["[スタンプ]", "[写真]", "[動画]", "☎ 通話時間 3:21"];

function quoteTsv(content) {
  return `"${content.replaceAll('"', '""')}"`;
}

function body(index) {
  if (index === 0) return `${MARKERS.first} 架空の会話を始めます`;
  if (index === total - 1) return `${MARKERS.last} 架空の会話はここまで`;
  if (index === Math.floor(total / 2) + 1) {
    return "とても長い一行のテスト / very long line / 很長的一行 🌊 ".repeat(400) + MARKERS.longLineTail;
  }
  if (index % 100 === 0) return `${MARKERS.checkpoint}${String(index).padStart(6, "0")} ${pick(phrases)}`;
  // Fabricated LINE-style location/contact lines (format not verified).
  if (index % 401 === 0) return "[位置情報] 架空駅前広場 https://maps.google.com/?q=0.0,0.0";
  if (index % 409 === 0) return "[連絡先] 架空 太郎";
  if (index % 97 === 0) {
    return quoteTsv([
      "複数行メッセージ（架空）",
      "  インデント付きの行",
      '引用符 "quoted" とタブ\tを含む行',
      "",
      `${MARKERS.multilineTail}_${index}`,
    ].join("\n"));
  }
  if (index % 23 === 0) return pick(placeholders);
  return pick(phrases);
}

const lines = [
  `[LINE] Chat history with ${speakers[1]}`,
  "Saved at 2026/03/31 23:59",
  "",
];
const start = Date.UTC(2026, 0, 5, 8, 0);
let minuteOffset = 0;
let currentDay = "";
const weekdays = ["日", "月", "火", "水", "木", "金", "土"];
for (let index = 0; index < total; index++) {
  minuteOffset += 1 + Math.floor(random() * 45);
  const at = new Date(start + minuteOffset * 60_000);
  const day = `${at.getUTCFullYear()}/${String(at.getUTCMonth() + 1).padStart(2, "0")}/${String(at.getUTCDate()).padStart(2, "0")}`;
  if (day !== currentDay) {
    if (currentDay) lines.push("");
    lines.push(`${day}(${weekdays[at.getUTCDay()]})`);
    currentDay = day;
  }
  const time = `${at.getUTCHours()}:${String(at.getUTCMinutes()).padStart(2, "0")}`;
  const speaker = index % 3 === 2 ? speakers[index % 2] : speakers[Math.floor(random() * 2)];
  lines.push(`${time}\t${speaker}\t${body(index)}`);
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, lines.join("\n") + "\n", "utf8");
console.log(`Wrote ${total} fabricated messages to ${out}`);
