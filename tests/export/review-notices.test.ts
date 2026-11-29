import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { detailReviewHints } from "@/lib/export/review-notices";

const msg = (content: string, index = 0): ChatMessage => ({
  id: `synthetic-${index}`,
  platform: "line",
  timestamp: Date.UTC(2026, 0, 1) + index * 60_000,
  senderId: "PERSON_A",
  senderName: "PERSON_A",
  content,
  type: "text",
});

describe("LINE location/contact review hints (fabricated only)", () => {
  it.each([
    "[位置情報]",
    "[位置情報] 架空駅前広場",
    "[Location] Fake Plaza",
    "[位置] 架空公園",
    "[null] https://maps.google.com/?q=0.0,0.0",
    "ここ https://maps.app.goo.gl/FAKE0000",
    "https://www.google.com/maps/place/Fake+Place",
  ])("counts a location-like message: %s", content => {
    expect(detailReviewHints([msg(content)])).toEqual({ location: 1, contact: 0 });
  });

  it.each(["[連絡先]", "[連絡先] 架空 太郎", "[Contact] Fake Person"])("counts a contact-like message: %s", content => {
    expect(detailReviewHints([msg(content)])).toEqual({ location: 0, contact: 1 });
  });

  it.each([
    "位置情報オンにしてる？",
    "連絡先交換しよう",
    "[写真]",
    "https://www.example.test/maps-are-fun",
    "see [Location] later",
  ])("ignores ordinary text: %s", content => {
    expect(detailReviewHints([msg(content)])).toEqual({ location: 0, contact: 0 });
  });

  it("counts each message once", () => {
    const hints = detailReviewHints([
      msg("[位置情報] https://maps.google.com/?q=0,0", 0),
      msg("[連絡先]", 1),
      msg("hello", 2),
    ]);
    expect(hints).toEqual({ location: 1, contact: 1 });
  });
});
