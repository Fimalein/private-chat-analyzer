"use client";

import { useMemo } from "react";
import type { ChatMessage } from "@/lib/chat-types";
import { deriveQuestionSummary } from "@/lib/analysis/questions";

type Locale = "ja" | "en" | "zh";
type Props = {
  messages: readonly ChatMessage[];
  locale: Locale;
  anonymous: boolean;
  usernameA: string | null;
  usernameB: string | null;
  /** Rendered inside the insights tabs: no outer card frame or title. */
  bare?: boolean;
};

const COPY = {
  ja: {
    title: "質問と返信",
    desc: "「？」か「?」を含むメッセージを質問として数えます（URL内は除く）。質問のあと24時間以内に相手から何かメッセージがあれば「返信あり」です。",
    warning: "返信があっても、質問に答えたとは限りません。「？」のない質問は数えられません。返信の有無や速さは、関心や誠実さを示す指標ではありません。",
    questions: "質問",
    share: "メッセージに占める割合",
    replied: "24時間以内に返信あり",
    median: "返信までの中央値",
    none: "—",
    you: "自分",
    other: "相手",
    noData: "2人の会話を読み込むと表示します。",
    howToRead: "この数字の読み方",
  },
  en: {
    title: "Questions and replies",
    desc: "Messages containing ? or ？ count as questions (URLs excluded). A question has a reply when the other person sent any message within 24 hours after it.",
    warning: "A reply is not necessarily an answer, and questions without a question mark are not counted. Whether or how fast someone replies does not measure interest or sincerity.",
    questions: "Questions",
    share: "Share of messages",
    replied: "Reply within 24h",
    median: "Median time to reply",
    none: "—",
    you: "Me",
    other: "Other",
    noData: "Available for imported conversations between two speakers.",
    howToRead: "How to read these numbers",
  },
  zh: {
    title: "提問與回覆",
    desc: "含有「？」或「?」的訊息視為提問（不含網址）。提問後24小時內對方傳送任何訊息即算「有回覆」。",
    warning: "有回覆不代表回答了問題；沒有問號的提問不會被計算。是否回覆或回覆速度不能代表關心或誠意。",
    questions: "提問",
    share: "占訊息比例",
    replied: "24小時內有回覆",
    median: "回覆時間中位數",
    none: "—",
    you: "我",
    other: "對方",
    noData: "匯入雙人對話後顯示。",
    howToRead: "如何解讀這些數字",
  },
} as const;

function duration(ms: number | null, locale: Locale) {
  if (ms === null) return "—";
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return locale === "en" ? `${minutes}m` : locale === "ja" ? `${minutes}分` : `${minutes}分`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return locale === "en" ? `${h}h ${m}m` : locale === "ja" ? `${h}時間${m}分` : `${h}小時${m}分`;
}

export function QuestionsCard({ messages, locale, anonymous, usernameA, usernameB, bare = false }: Props) {
  const copy = COPY[locale];
  const numbers = locale === "en" ? "en-US" : locale === "zh" ? "zh-TW" : "ja-JP";
  const summary = useMemo(
    () => deriveQuestionSummary(messages, usernameA, usernameB),
    [messages, usernameA, usernameB],
  );
  const names = [
    anonymous || !usernameA ? copy.you : usernameA,
    anonymous || !usernameB ? copy.other : usernameB,
  ];
  const percent = (part: number, whole: number) =>
    whole === 0 ? copy.none : `${Math.round((part / whole) * 100).toLocaleString(numbers)}%`;

  return (
    <section aria-label={copy.title} className={bare ? "" : "mt-3 rounded-3xl border border-card-border bg-card p-4 sm:mt-4 sm:p-5"}>
      <h2 className={bare ? "sr-only" : "font-serif text-lg font-bold text-accent-deep sm:text-xl"}>{copy.title}</h2>
      {!summary.available ? (
        <p className="mt-4 text-sm text-muted">{copy.noData}</p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {summary.people.map((person, index) => (
            <div key={index} className="min-w-0 rounded-2xl bg-[#faf6ff] p-3.5">
              <h3 className="truncate text-sm font-semibold text-accent-deep" title={anonymous ? undefined : names[index]}>{names[index]}</h3>
              <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3">
                <div>
                  <p className="text-[11px] text-muted">{copy.questions}</p>
                  <p className="font-mono text-xl font-bold text-accent-deep">{person.questions.toLocaleString(numbers)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted">{copy.share}</p>
                  <p className="font-mono text-xl font-bold text-accent-deep">{percent(person.questions, person.messages)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-muted">{copy.replied}</p>
                  <p className="font-mono text-base font-bold">
                    {percent(person.replied, person.questions)}
                    <span className="ml-1 text-xs font-normal text-muted">({person.replied.toLocaleString(numbers)}/{person.questions.toLocaleString(numbers)})</span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-muted">{copy.median}</p>
                  <p className="font-mono text-base font-bold">{duration(person.medianReplyMs, locale)}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <details className="mt-4 text-xs leading-5 text-muted">
        <summary className="cursor-pointer font-semibold">ℹ️ {copy.howToRead}</summary>
        <p className="mt-1">{copy.desc}</p>
        <p className="mt-1">{copy.warning}</p>
      </details>
    </section>
  );
}
