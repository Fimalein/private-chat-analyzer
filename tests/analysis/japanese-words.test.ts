import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { countMessageWords, tokenizeText } from "@/lib/words";

const msg = (index: number, content: string): ChatMessage => ({
  id: `synthetic-${index}`,
  platform: "line",
  timestamp: Date.UTC(2026, 0, 1) + index * 60_000,
  senderId: "PERSON_A",
  senderName: "PERSON_A",
  content,
  type: "text",
});

describe("Japanese word cloud tokens (fabricated text)", () => {
  it("keeps kana/kanji words and drops particles and verb endings", () => {
    const words = countMessageWords([
      msg(0, "東京でラーメン食べたよ！めっちゃ美味しかったｗｗ"),
      msg(1, "ありがとう、またラーメン行こうね"),
      msg(2, "ﾗｰﾒﾝ屋の新作が好きなんだけど"),
    ]).map(w => w.word);
    expect(words).toEqual(expect.arrayContaining(["ラーメン", "東京", "めっちゃ", "ありがとう", "新作", "ww"]));
    for (const noise of ["で", "よ", "べた", "ね", "だけど", "なん"]) expect(words).not.toContain(noise);
  });

  it("normalizes half-width katakana so variants count together", () => {
    const top = countMessageWords([msg(0, "ラーメン"), msg(1, "ﾗｰﾒﾝ"), msg(2, "ラーメンだよ")])[0];
    expect(top).toEqual({ word: "ラーメン", count: 3 });
  });

  it("ignores LINE placeholder words", () => {
    const words = countMessageWords([msg(0, "[ファイル]"), msg(1, "[位置情報]"), msg(2, "メッセージの送信を取り消しました")])
      .map(w => w.word);
    expect(words).not.toContain("ファイル");
    expect(words).not.toContain("位置情報");
    expect(words).not.toContain("送信");
  });

  it("leaves Chinese text on the existing path", () => {
    expect(tokenizeText("我們明天去台北吃飯")).not.toHaveLength(0);
    expect(tokenizeText("我們明天去台北吃飯").some(token => /[぀-ヿ]/u.test(token))).toBe(false);
  });
});
