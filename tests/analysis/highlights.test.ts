import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { deriveChatHighlights, distinctiveWords } from "@/lib/analysis/highlights";

const A = "Synthetic A";
const B = "Synthetic B";
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
let seq = 0;
const msg = (timestamp: number, sender: string, content = "hi", type: ChatMessage["type"] = "text"): ChatMessage => ({
  id: `synthetic-${seq++}`, platform: "line", timestamp, senderId: sender, senderName: sender, content, type,
});

describe("chat highlights (fabricated data)", () => {
  const messages = [
    msg(at(2024, 11, 29), B, "first 😊"),
    msg(at(2024, 11, 30), A, "ok 👍🏽👍🏽"),
    msg(at(2024, 12, 1), A, "[スタンプ]", "sticker"),
    msg(at(2024, 12, 1, 13), B, "😊"),
    msg(at(2024, 12, 1, 14), B, "😊"),
    msg(at(2025, 3, 3), A, "later"),
    msg(at(2025, 11, 29), A, "anniversary"),
    msg(at(2025, 11, 29, 13), B, "system", "system"),
  ];
  const result = deriveChatHighlights(messages, A, B, new Date(2026, 10, 29, 9));

  it("finds the first message, busiest day and longest streak by local date", () => {
    expect(result.available).toBe(true);
    expect(result.first).toEqual({ dayKey: "2024-11-29", sender: 1 });
    expect(result.busiestDay).toEqual({ dayKey: "2024-12-01", count: 3 });
    expect(result.longestStreak).toEqual({ days: 3, startKey: "2024-11-29", endKey: "2024-12-01" });
  });

  it("lists the same calendar day in earlier years, nearest first", () => {
    expect(result.onThisDay).toEqual([
      { yearsAgo: 1, dayKey: "2025-11-29", count: 1 },
      { yearsAgo: 2, dayKey: "2024-11-29", count: 1 },
    ]);
  });

  it("counts stickers and top emojis per person, keeping skin-tone sequences intact", () => {
    expect(result.people[0]).toMatchObject({ messages: 4, stickers: 1, topEmojis: [{ emoji: "👍🏽", count: 2 }] });
    expect(result.people[1]).toMatchObject({ messages: 3, stickers: 0, topEmojis: [{ emoji: "😊", count: 3 }] });
  });

  it("never returns message text", () => {
    expect(JSON.stringify(result)).not.toMatch(/anniversary|later/);
  });

  it("is unavailable without two named speakers", () => {
    expect(deriveChatHighlights(messages, A, null).available).toBe(false);
    expect(deriveChatHighlights([], A, B).available).toBe(false);
  });
});

describe("distinctive words", () => {
  it("keeps words one person clearly uses more", () => {
    const mine = [{ word: "めっちゃ", count: 10 }, { word: "了解", count: 8 }, { word: "rare", count: 2 }];
    const theirs = [{ word: "了解", count: 9 }, { word: "めっちゃ", count: 1 }];
    expect(distinctiveWords(mine, theirs)).toEqual([{ word: "めっちゃ", count: 10, share: 10 / 11 }]);
  });
});
