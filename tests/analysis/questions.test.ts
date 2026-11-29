import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { deriveQuestionSummary, isQuestion } from "@/lib/analysis/questions";

const A = "Synthetic A";
const B = "Synthetic B";
const H = 60 * 60 * 1000;
let seq = 0;
const msg = (hours: number, sender: string, content: string, type: ChatMessage["type"] = "text"): ChatMessage => ({
  id: `synthetic-${seq++}`, platform: "line", timestamp: Date.UTC(2026, 0, 1) + hours * H,
  senderId: sender, senderName: sender, content, type,
});

describe("question detection", () => {
  it.each(["明日行く？", "really?", "どう?? 🤔"])("detects %s", text => expect(isQuestion(msg(0, A, text))).toBe(true));
  it.each(["https://example.test/?q=1", "了解", "どうする"])("ignores %s", text => expect(isQuestion(msg(0, A, text))).toBe(false));
  it("ignores non-text messages", () => expect(isQuestion(msg(0, A, "?", "sticker"))).toBe(false));
});

describe("question summary (fabricated)", () => {
  const messages = [
    msg(0, A, "ごはん食べた？"),
    msg(0.5, A, "今どこ？"),
    msg(1, B, "まだ！"),
    msg(2, B, "週末あいてる？"),
    msg(30, A, "ごめん今見た"),
    msg(31, A, "これどう?"),
  ];

  it("counts questions and replies within 24 hours, with median reply time", () => {
    const summary = deriveQuestionSummary(messages, A, B);
    expect(summary.available).toBe(true);
    expect(summary.people[0]).toEqual({ messages: 4, questions: 3, replied: 2, medianReplyMs: 0.75 * H });
    expect(summary.people[1]).toEqual({ messages: 2, questions: 1, replied: 0, medianReplyMs: null });
  });

  it("swaps symmetrically when the speakers are swapped", () => {
    const swapped = messages.map(m => ({ ...m, senderId: m.senderId === A ? B : A, senderName: m.senderName === A ? B : A }));
    const summary = deriveQuestionSummary(swapped, B, A);
    expect(summary.people).toEqual(deriveQuestionSummary(messages, A, B).people);
  });

  it("is unavailable without two named speakers", () => {
    expect(deriveQuestionSummary(messages, A, null).available).toBe(false);
  });
});
