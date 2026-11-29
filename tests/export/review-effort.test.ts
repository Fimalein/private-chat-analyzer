import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { buildChatGptExportPack } from "@/lib/export/chatgpt-pack";
import { LONG_REVIEW_CHARACTERS, LONG_REVIEW_LINES, reviewEffort } from "@/lib/export/review-effort";

const msg = (index: number, content = `SYNTHETIC_FIXTURE message ${index}`): ChatMessage => ({
  id: `synthetic-${index}`,
  platform: "line",
  timestamp: Date.UTC(2026, 0, 1) + index * 60_000,
  senderId: index % 2 ? "PERSON_A" : "PERSON_B",
  senderName: index % 2 ? "PERSON_A" : "PERSON_B",
  content,
  type: "text",
});

describe("review effort (synthetic only)", () => {
  it("counts lines without a phantom trailing line and code points instead of UTF-16 units", () => {
    expect(reviewEffort("")).toEqual({ lines: 0, characters: 0, long: false });
    expect(reviewEffort("a\nb\n").lines).toBe(2);
    expect(reviewEffort("a\nb").lines).toBe(2);
    expect(reviewEffort("🌱👍🏽").characters).toBe(3);
  });

  it("flags previews over the line or character threshold", () => {
    expect(reviewEffort("x\n".repeat(LONG_REVIEW_LINES)).long).toBe(false);
    expect(reviewEffort("x\n".repeat(LONG_REVIEW_LINES + 1)).long).toBe(true);
    expect(reviewEffort("あ".repeat(LONG_REVIEW_CHARACTERS + 1)).long).toBe(true);
  });

  it("does not warn for the default last-25 excerpt but does for a long history", () => {
    const recent = buildChatGptExportPack(Array.from({ length: 25 }, (_, i) => msg(i)), [],
      { dateMode: { mode: "relative_day" } });
    expect(recent.files.some(file => reviewEffort(file.content).long)).toBe(false);
    const long = buildChatGptExportPack(Array.from({ length: 2000 }, (_, i) => msg(i)), [],
      { dateMode: { mode: "relative_day" } });
    const txt = long.files.find(file => file.name === "chat_redacted.txt")!;
    expect(reviewEffort(txt.content).long).toBe(true);
  });
});
