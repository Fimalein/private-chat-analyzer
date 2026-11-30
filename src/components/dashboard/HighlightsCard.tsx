"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { ChatMessage } from "@/lib/chat-types";
import { deriveChatHighlights, deriveDistinctiveWords } from "@/lib/analysis/highlights";
import type { WordCount } from "@/lib/words";

type Locale = "ja" | "en" | "zh";
type Props = {
  messages: ChatMessage[];
  locale: Locale;
  anonymous: boolean;
  usernameA: string | null;
  usernameB: string | null;
  /** Rendered inside the insights tabs: no outer card frame or title. */
  bare?: boolean;
  onJumpDay: (dayKey: string) => void;
};

const COPY = {
  ja: {
    title: "ハイライト",
    desc: "日付・件数・絵文字・単語だけを表示し、メッセージ本文は表示しません。日付を押すと、その日の会話を端末内で開きます。",
    first: "最初のメッセージ",
    busiest: "一番盛り上がった日",
    streak: "最長連続日数",
    onThisDay: "n年前の今日",
    none: "なし",
    yearsAgo: (n: number) => `${n}年前`,
    messages: (n: string) => `${n}件`,
    days: (n: string) => `${n}日`,
    by: "送信",
    sent: "メッセージ",
    stickers: "スタンプ",
    emojis: "よく使う絵文字",
    phrases: "口ぐせ（相手よりよく使う言葉）",
    phrasesButton: "口ぐせを調べる（端末内で計算）",
    phrasesWorking: "計算中…",
    phrasesNone: "目立つ言葉は見つかりませんでした",
    phrasesNote: "3回以上使っていて、2人の使用回数の合計のうち7割以上を占める言葉。単語の切り分けは目安です。",
    you: "自分",
    other: "相手",
    noData: "2人の会話を読み込むと表示します。",
    howToRead: "この数字の読み方",
  },
  en: {
    title: "Highlights",
    desc: "Shows dates, counts, emojis and words only, never message text. Tap a date to open that day's messages on this device.",
    first: "First message",
    busiest: "Busiest day",
    streak: "Longest daily streak",
    onThisDay: "On this day",
    none: "None",
    yearsAgo: (n: number) => (n === 1 ? "1 year ago" : `${n} years ago`),
    messages: (n: string) => `${n} messages`,
    days: (n: string) => `${n} days`,
    by: "sent by",
    sent: "Messages",
    stickers: "Stickers",
    emojis: "Favorite emojis",
    phrases: "Signature words (used more than the other person)",
    phrasesButton: "Find signature words (computed on this device)",
    phrasesWorking: "Computing…",
    phrasesNone: "No distinctive words found",
    phrasesNote: "Words used at least 3 times and making up at least 70% of both people's uses. Word splitting is approximate.",
    you: "Me",
    other: "Other",
    noData: "Available for imported conversations between two speakers.",
    howToRead: "How to read these numbers",
  },
  zh: {
    title: "亮點",
    desc: "只顯示日期、數量、表情符號與詞語，不顯示訊息內文。點選日期可在本機開啟當天的對話。",
    first: "第一則訊息",
    busiest: "最熱絡的一天",
    streak: "最長連續天數",
    onThisDay: "n年前的今天",
    none: "無",
    yearsAgo: (n: number) => `${n}年前`,
    messages: (n: string) => `${n} 則`,
    days: (n: string) => `${n} 天`,
    by: "發送者",
    sent: "訊息",
    stickers: "貼圖",
    emojis: "常用表情符號",
    phrases: "口頭禪（比對方更常用的詞）",
    phrasesButton: "找出口頭禪（在本機計算）",
    phrasesWorking: "計算中…",
    phrasesNone: "沒有找到明顯的詞語",
    phrasesNote: "使用至少3次、且占雙方使用次數70%以上的詞。斷詞僅供參考。",
    you: "我",
    other: "對方",
    noData: "匯入雙人對話後顯示。",
    howToRead: "如何解讀這些數字",
  },
} as const;

function DayButton({ dayKey, onJumpDay, children }: {
  dayKey: string; onJumpDay: (dayKey: string) => void; children?: ReactNode;
}) {
  return (
    <button type="button" onClick={() => onJumpDay(dayKey)}
      className="mt-1 inline-flex flex-wrap items-center gap-x-1 rounded-full border border-card-border bg-white px-2.5 py-1 text-left text-xs font-semibold tabular-nums transition hover:border-accent hover:text-accent-deep">
      {dayKey}{children}<span aria-hidden="true">↗</span>
    </button>
  );
}

export function HighlightsCard({ messages, locale, anonymous, usernameA, usernameB, onJumpDay, bare = false }: Props) {
  const copy = COPY[locale];
  const numbers = locale === "en" ? "en-US" : locale === "zh" ? "zh-TW" : "ja-JP";
  const fmt = (value: number) => value.toLocaleString(numbers);
  const highlights = useMemo(
    () => deriveChatHighlights(messages, usernameA, usernameB),
    [messages, usernameA, usernameB],
  );
  // Results are tied to the conversation they were computed for, so switching
  // chats never shows another chat's words.
  const [computed, setComputed] = useState<{
    source: ChatMessage[]; a: string; b: string; result: readonly (readonly WordCount[])[];
  } | null>(null);
  const [working, setWorking] = useState(false);
  const phrases = computed && computed.source === messages && computed.a === usernameA && computed.b === usernameB
    ? computed.result
    : null;

  const names = [
    anonymous || !usernameA ? copy.you : usernameA,
    anonymous || !usernameB ? copy.other : usernameB,
  ];

  function findPhrases() {
    if (!usernameA || !usernameB) return;
    setWorking(true);
    // Let the button state paint before the synchronous count runs.
    window.setTimeout(() => {
      setComputed({ source: messages, a: usernameA, b: usernameB, result: deriveDistinctiveWords(messages, usernameA, usernameB) });
      setWorking(false);
    }, 30);
  }

  return (
    <section aria-label={copy.title} className={bare ? "" : "mt-3 rounded-3xl border border-card-border bg-card p-4 sm:mt-4 sm:p-5"}>
      <h2 className={bare ? "sr-only" : "font-serif text-lg font-bold text-accent-deep sm:text-xl"}>{copy.title}</h2>
      {!highlights.available ? (
        <p className="mt-4 text-sm text-muted">{copy.noData}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <div className="min-w-0 rounded-2xl bg-[#faf6ff] p-3.5">
              <p className="text-[11px] text-muted">{copy.first}</p>
              {highlights.first ? (
                <>
                  <DayButton dayKey={highlights.first.dayKey} onJumpDay={onJumpDay} />
                  <p className="mt-1 truncate text-xs text-muted">{copy.by}: {names[highlights.first.sender]}</p>
                </>
              ) : <p className="text-sm">{copy.none}</p>}
            </div>
            <div className="min-w-0 rounded-2xl bg-[#faf6ff] p-3.5">
              <p className="text-[11px] text-muted">{copy.busiest}</p>
              {highlights.busiestDay ? (
                <>
                  <p className="font-mono text-xl font-bold text-accent-deep">{copy.messages(fmt(highlights.busiestDay.count))}</p>
                  <DayButton dayKey={highlights.busiestDay.dayKey} onJumpDay={onJumpDay} />
                </>
              ) : <p className="text-sm">{copy.none}</p>}
            </div>
            <div className="min-w-0 rounded-2xl bg-[#faf6ff] p-3.5">
              <p className="text-[11px] text-muted">{copy.streak}</p>
              {highlights.longestStreak ? (
                <>
                  <p className="font-mono text-xl font-bold text-accent-deep">{copy.days(fmt(highlights.longestStreak.days))}</p>
                  <DayButton dayKey={highlights.longestStreak.startKey} onJumpDay={onJumpDay}>
                    <span className="font-normal text-muted">〜{highlights.longestStreak.endKey}</span>
                  </DayButton>
                </>
              ) : <p className="text-sm">{copy.none}</p>}
            </div>
            <div className="min-w-0 rounded-2xl bg-[#faf6ff] p-3.5">
              <p className="text-[11px] text-muted">{copy.onThisDay}</p>
              {highlights.onThisDay.length === 0 ? (
                <p className="mt-1 text-sm">{copy.none}</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {highlights.onThisDay.slice(0, 4).map(entry => (
                    <li key={entry.dayKey} className="flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-semibold">{copy.yearsAgo(entry.yearsAgo)}</span>
                      <span className="tabular-nums text-muted">{copy.messages(fmt(entry.count))}</span>
                      <DayButton dayKey={entry.dayKey} onJumpDay={onJumpDay} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {highlights.people.map((person, index) => (
              <div key={index} className="min-w-0 rounded-2xl bg-[#faf6ff] p-3.5">
                <h3 className="truncate text-sm font-semibold text-accent-deep" title={anonymous ? undefined : names[index]}>{names[index]}</h3>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[11px] text-muted">{copy.sent}</p>
                    <p className="font-mono text-base font-bold">{fmt(person.messages)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted">{copy.stickers}</p>
                    <p className="font-mono text-base font-bold">{fmt(person.stickers)}</p>
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-muted">{copy.emojis}</p>
                <p className="mt-1 flex flex-wrap gap-2 text-sm">
                  {person.topEmojis.length === 0 ? copy.none : person.topEmojis.map(item => (
                    <span key={item.emoji} className="tabular-nums">{item.emoji}<span className="ml-0.5 text-xs text-muted">{fmt(item.count)}</span></span>
                  ))}
                </p>
                {phrases ? (
                  <>
                    <p className="mt-3 text-[11px] text-muted">{copy.phrases}</p>
                    <p className="mt-1 flex flex-wrap gap-1.5 text-sm">
                      {phrases[index].length === 0 ? <span className="text-xs text-muted">{copy.phrasesNone}</span> : phrases[index].map(word => (
                        <span key={word.word} className="rounded-full bg-white px-2 py-0.5 text-xs">
                          {word.word}<span className="ml-1 tabular-nums text-muted">{fmt(word.count)}</span>
                        </span>
                      ))}
                    </p>
                  </>
                ) : null}
              </div>
            ))}
          </div>
          {phrases ? null : (
            <button type="button" onClick={findPhrases} disabled={working}
              className="mt-3 rounded-full border border-accent px-4 py-2 text-xs font-semibold text-accent-deep disabled:opacity-50">
              {working ? copy.phrasesWorking : copy.phrasesButton}
            </button>
          )}
        </>
      )}
      <details className="mt-4 text-xs leading-5 text-muted">
        <summary className="cursor-pointer font-semibold">ℹ️ {copy.howToRead}</summary>
        <p className="mt-1">{copy.desc}</p>
        <p className="mt-1">{copy.phrasesNote}</p>
      </details>
    </section>
  );
}
