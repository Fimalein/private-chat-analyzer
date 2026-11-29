import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { applyEntityMappings } from "@/lib/privacy/entity-map";
import {
  foldForMaskCheck, maskTermMappings, maskTermVariants, suggestMaskCandidates, survivingMaskTerms,
} from "@/lib/privacy/mask-terms";

const msg = (i: number, content: string): ChatMessage => ({
  id: `synthetic-${i}`, platform: "line", timestamp: Date.UTC(2026, 0, 1) + i * 60_000,
  senderId: "PERSON_A", senderName: "PERSON_A", content, type: "text",
});

describe("mask terms (fabricated names only)", () => {
  it("registers kana and case variants under one replacement", () => {
    expect(maskTermVariants("タケシ")).toEqual(expect.arrayContaining(["タケシ", "たけし"]));
    expect(maskTermVariants("Fakeo")).toEqual(expect.arrayContaining(["Fakeo", "fakeo", "FAKEO"]));
    expect(maskTermVariants("ｶﾅ")).toEqual(expect.arrayContaining(["カナ", "かな"]));
    const mappings = maskTermMappings("タケシ", "person", []);
    expect(new Set(mappings.map(m => m.replacement))).toEqual(new Set(["NAME_1"]));
    expect(applyEntityMappings("たけしとタケシ", mappings)).toBe("NAME_1とNAME_1");
  });

  it("numbers replacements per kind and skips duplicates and 1-character terms", () => {
    const first = maskTermMappings("架空駅", "location", []);
    const second = maskTermMappings("架空公園", "location", first);
    expect(second[0].replacement).toBe("PLACE_2");
    expect(maskTermMappings("架空駅", "location", [...first, ...second])).toEqual([]);
    expect(maskTermMappings("A", "person", [])).toEqual([]);
  });

  it("reuses the replacement when a new spelling of a registered word is added", () => {
    const first = maskTermMappings("たっくん", "person", []);
    const halfWidth = maskTermMappings("ﾀｯｸﾝ", "person", first);
    expect(halfWidth.length).toBeGreaterThan(0);
    expect(new Set(halfWidth.map(m => m.replacement))).toEqual(new Set(["NAME_1"]));
    expect(applyEntityMappings("ﾀｯｸﾝとたっくん", [...first, ...halfWidth])).toBe("NAME_1とNAME_1");
  });

  it("finds terms that survive in another spelling, ignoring placeholders", () => {
    const mappings = maskTermMappings("架空高校", "school", []);
    expect(survivingMaskTerms(["SCHOOL_1に行く", "NAME_1"], mappings)).toEqual([]);
    expect(survivingMaskTerms(["架空​高校で"], mappings)).toEqual(["架空高校"]);
    const latin = maskTermMappings("Fakeo", "person", []);
    expect(survivingMaskTerms(["ＦＡＫＥＯ said hi"], latin)).toEqual(["Fakeo"]);
  });

  it("folds width, kana and case for detection", () => {
    expect(foldForMaskCheck("ﾀｹｼ")).toBe(foldForMaskCheck("たけし"));
    expect(foldForMaskCheck("ＡＢＣ")).toBe("abc");
  });

  it("suggests name-like words before honorifics", () => {
    const suggestions = suggestMaskCandidates([
      msg(0, "昨日架空田さんと会った"),
      msg(1, "架空田さんによろしく"),
      msg(2, "たっくんが来た"),
      msg(3, "あとはゆいちゃん"),
      msg(4, "みんなお疲れさま、お母さんに言う"),
      msg(5, "タケシくんまた明日"),
    ], []).map(s => s.term);
    expect(suggestions[0]).toBe("架空田");
    expect(suggestions).toEqual(expect.arrayContaining(["たっくん", "ゆいちゃん", "タケシ"]));
    expect(suggestions).not.toContain("お母さん");
    expect(suggestions.some(term => term.includes("昨日"))).toBe(false);
  });

  it("does not suggest terms that are already registered", () => {
    const existing = maskTermMappings("タケシ", "person", []);
    expect(suggestMaskCandidates([msg(0, "タケシくん")], existing)).toEqual([]);
  });
});

import { buildChatGptExportPack } from "@/lib/export/chatgpt-pack";
import { MaskTermSurvivedError } from "@/lib/privacy/mask-terms";

describe("mask terms in the four-file export", () => {
  const messages = [msg(0, "タケシと架空高校に行った"), { ...msg(1, "了解"), senderId: "PERSON_B", senderName: "PERSON_B" }];
  const mappings = [...maskTermMappings("タケシ", "person", []), ...maskTermMappings("架空高校", "school", [])];

  it("replaces registered terms in all four files", () => {
    const pack = buildChatGptExportPack(messages, mappings, { dateMode: { mode: "relative_day" } });
    const all = pack.files.map(file => file.content).join("\n");
    expect(all).toContain("NAME_1とSCHOOL_1に行った");
    expect(all).not.toContain("タケシ");
    expect(all).not.toContain("架空高校");
  });

  it("blocks when a registered term survives in another spelling", () => {
    const halfWidth = [msg(0, "ﾀｹｼ来た"), messages[1]];
    let caught: unknown;
    try { buildChatGptExportPack(halfWidth, mappings, { dateMode: { mode: "relative_day" } }); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(MaskTermSurvivedError);
    expect(String(caught)).toContain("EXPORT_BLOCKED_MASK_TERM");
    expect(String(caught)).not.toContain("タケシ");
  });
});
