"use client";

import { useState } from "react";
import type { ChatMessage } from "@/lib/chat-types";
import { ConversationFlowCard } from "@/components/dashboard/ConversationFlowCard";
import { HighlightsCard } from "@/components/dashboard/HighlightsCard";
import { QuestionsCard } from "@/components/dashboard/QuestionsCard";

type Locale = "ja" | "en" | "zh";
type Tab = "highlights" | "flow" | "questions";
type Props = {
  messages: ChatMessage[];
  locale: Locale;
  anonymous: boolean;
  usernameA: string | null;
  usernameB: string | null;
  onJumpDay: (dayKey: string) => void;
};

const TABS: Record<Locale, { title: string; tabs: Record<Tab, string> }> = {
  ja: { title: "もっと見る", tabs: { highlights: "ハイライト", flow: "会話の往復", questions: "質問と返信" } },
  en: { title: "More insights", tabs: { highlights: "Highlights", flow: "Turns & timing", questions: "Questions" } },
  zh: { title: "更多分析", tabs: { highlights: "亮點", flow: "對話往返", questions: "提問與回覆" } },
};
const ICONS: Record<Tab, string> = { highlights: "✨", flow: "💬", questions: "❓" };
const ORDER: Tab[] = ["highlights", "flow", "questions"];

/** One card with tabs instead of three long cards stacked on the page. */
export function InsightsTabs(props: Props) {
  const [tab, setTab] = useState<Tab>("highlights");
  const copy = TABS[props.locale];
  return (
    <section aria-label={copy.title} className="mt-3 rounded-3xl border border-card-border bg-card p-4 sm:mt-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-lg font-bold text-accent-deep sm:text-xl">{copy.title}</h2>
        <div role="tablist" aria-label={copy.title} className="flex max-w-full gap-1 overflow-x-auto rounded-full bg-[#f3ecfd] p-1 [scrollbar-width:none]">
          {ORDER.map(key => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition sm:text-sm ${
                tab === key ? "bg-white text-accent-deep shadow-sm" : "text-muted hover:text-accent-deep"}`}>
              <span aria-hidden="true">{ICONS[key]}</span>{copy.tabs[key]}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" className="mt-4">
        {tab === "highlights" ? <HighlightsCard {...props} bare /> : null}
        {tab === "flow" ? <ConversationFlowCard {...props} bare /> : null}
        {tab === "questions" ? <QuestionsCard {...props} bare /> : null}
      </div>
    </section>
  );
}
