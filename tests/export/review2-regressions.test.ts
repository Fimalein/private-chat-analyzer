/**
 * Regressions for the second independent review (2026-12-02). Fabricated
 * names and values only.
 */
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { buildChatGptExportPack } from "@/lib/export/chatgpt-pack";
import { participantNameHints } from "@/lib/export/review-notices";
import { maskTermMappings, MaskTermSurvivedError, survivingMaskTerms } from "@/lib/privacy/mask-terms";
import { auditUnmaskedSecrets } from "@/lib/privacy/secret-guard";
import type { EntityMapping } from "@/lib/privacy/types";

let seq = 0;
const msg = (sender: string, content: string): ChatMessage => ({
  id: `synthetic-${seq}`, platform: "line", timestamp: Date.UTC(2026, 0, 1) + seq++ * 60_000,
  senderId: sender, senderName: sender, content, type: "text",
});
const relative = { dateMode: { mode: "relative_day" as const } };
const bodies = (messages: ChatMessage[], mappings: EntityMapping[] = [], options: object = {}) =>
  buildChatGptExportPack(messages, mappings, { ...relative, ...options })
    .files.find(file => file.name === "chat_redacted.jsonl")!.content.trim().split("\n")
    .map(line => JSON.parse(line) as { sender: string; content: string });

describe("M1: participant with no message in the selection", () => {
  const selection = [msg("Taro", "FAKE ねえ Hanako 返事して 1"), msg("Taro", "FAKE Hanako？")];

  it("replaces the absent participant's name with an unused alias", () => {
    const out = bodies(selection, [], { participantNames: ["Hanako", "Taro"] });
    expect(out.map(m => m.sender)).toEqual(["PERSON_A", "PERSON_A"]);
    expect(out[0].content).toBe("FAKE ねえ PERSON_B 返事して 1");
    const pack = buildChatGptExportPack(selection, [], { ...relative, participantNames: ["Hanako", "Taro"] });
    expect(pack.files.map(f => f.content).join("\n")).not.toContain("Hanako");
  });

  it("counts those messages in the name hint", () => {
    expect(participantNameHints(selection, ["Hanako", "Taro"]).fullNameMessages).toBe(2);
    expect(participantNameHints(selection).fullNameMessages).toBe(0);
  });

  it("ties a participant registered as a mask word to that participant's alias", () => {
    const mappings = maskTermMappings("Hanako", "person", []);
    const out = bodies(selection, mappings, { participantNames: ["Hanako", "Taro"] });
    // Hanako -> NAME_1 (mask word) -> PERSON_B, the same as a present speaker.
    expect(out[0].content).toBe("FAKE ねえ PERSON_B 返事して 1");
  });
});

describe("M2: name replacement must not corrupt words or placeholders", () => {
  it("leaves short kana names inside longer words and replaces them standing alone", () => {
    const out = bodies([msg("あや", "ごめん、あやまるよ"), msg("ゆう", "ゆうがたに会おう"), msg("ゆう", "あや、ゆうさんだよ")]);
    expect(out.map(m => m.content)).toEqual(["ごめん、あやまるよ", "ゆうがたに会おう", "PERSON_A、PERSON_Bさんだよ"]);
  });

  it("leaves short Latin names inside longer words", () => {
    const out = bodies([msg("Al", "Also, I will call Al."), msg("Ken", "Kenya trip with Ken")]);
    expect(out.map(m => m.content)).toEqual(["Also, I will call PERSON_A.", "Kenya trip with PERSON_B"]);
  });

  it("never rewrites the inside of an existing placeholder", () => {
    const email: EntityMapping[] = [{ source: "fake@example.test", replacement: "EMAIL_1", kind: "other" }];
    expect(bodies([msg("AI", "mail fake@example.test"), msg("Bo", "ok")], email)[0].content).toBe("mail EMAIL_1");
    const mask = maskTermMappings("たっくん", "person", []);
    expect(bodies([msg("NA", "たっくんに会った"), msg("Bo", "ok")], mask)[0].content).toBe("NAME_1に会った");
  });

  it("keeps NAME_10 distinct from a speaker registered as a mask word", () => {
    let mappings: EntityMapping[] = [];
    for (const word of ["たっくん", ...Array.from({ length: 9 }, (_, i) => `架空人物${String.fromCharCode(0x41 + i)}`)]) {
      mappings = [...mappings, ...maskTermMappings(word, "person", mappings)];
    }
    const out = bodies([msg("たっくん", "架空人物Iが来た"), msg("Bo", "ok")], mappings);
    expect(out[0].content).toBe("NAME_10が来た");
  });

  it("reports names that were left in place", () => {
    const hints = participantNameHints([msg("あや", "ごめん、あやまるよ"), msg("ゆう", "ok")]);
    expect(hints).toEqual({ fullNameMessages: 0, partialNameMessages: 1 });
  });
});

describe("L1: swapped variant keeps body references with their speaker", () => {
  it("swaps names that touch other characters", () => {
    const messages = [msg("Taro", "Tarokun here. Taro_01 is my id. Taros bag"), msg("Hana", "Taro2号? PERSON_A said so")];
    const original = bodies(messages, [], { observerVariant: "original" });
    const swapped = bodies(messages, [], { observerVariant: "swapped" });
    expect(original[0]).toEqual({ ...original[0], sender: "PERSON_A", content: "PERSON_Akun here. PERSON_A_01 is my id. PERSON_As bag" });
    expect(swapped[0]).toEqual({ ...swapped[0], sender: "PERSON_B", content: "PERSON_Bkun here. PERSON_B_01 is my id. PERSON_Bs bag" });
    expect(swapped[1].content).toBe("PERSON_B2号? PERSON_B said so");
  });
});

describe("L2: app placeholders after a credential label are not credentials", () => {
  it("lets a masked credential through and still blocks the raw one", () => {
    const raw = [msg("Taro", "my password is fakehunter2"), msg("Hana", "ok")];
    expect(auditUnmaskedSecrets(raw, raw).unmasked).toBeGreaterThan(0);
    const mappings = maskTermMappings("fakehunter2", "other", []);
    expect(bodies(raw, mappings)[0].content).toBe("my password is TERM_1");
  });

  it("does not treat a speaker alias or mask word after a label as a secret", () => {
    const out = bodies([msg("たろう", "ok"), msg("はなこ", "パスワードは たろうの誕生日だよ")]);
    expect(out[1].content).toBe("パスワードは PERSON_Aの誕生日だよ");
    const mask = maskTermMappings("たっくん", "person", []);
    expect(bodies([msg("Aa", "パスワードは たっくんの誕生日だよ"), msg("Bo", "ok")], mask)[0].content)
      .toBe("パスワードは NAME_1の誕生日だよ");
  });
});

describe("L3: English credential phrasing", () => {
  const detected = (text: string) => auditUnmaskedSecrets([msg("Aa", text)], [msg("Aa", text)]).unmasked > 0;
  it.each([
    "password is: fakehunter2", "my password for wifi is fakehunter2", "pw is fakehunter2",
    "verification code 482913", "secret is fakehunter2", "PIN is 4821",
  ])("detects %s", text => expect(detected(text)).toBe(true));
  it.each([
    "dress code is smart-casual", "postal code: 000-0000", "error code: E-1234", "the code is Ready",
    "password Protected folder", "my password is weak", "the secret is out",
  ])("allows %s", text => expect(detected(text)).toBe(false));
});

describe("L4/L5: mask-word survivor check", () => {
  it("ignores Privacy Review placeholders such as POSTAL_1 and IP_1", () => {
    expect(survivingMaskTerms(["POSTAL_1 です"], maskTermMappings("Al", "person", []))).toEqual([]);
    expect(survivingMaskTerms(["IP_1 から"], maskTermMappings("Ip", "other", []))).toEqual([]);
  });

  it("sees through soft hyphens, direction marks and variation selectors", () => {
    const mappings = maskTermMappings("たっくん", "person", []);
    for (const hidden of ["た­っくん", "た‎っくん", "たっく️ん"]) {
      expect(survivingMaskTerms([hidden], mappings)).toEqual(["たっくん"]);
      expect(() => buildChatGptExportPack([msg("Aa", hidden), msg("Bo", "ok")], mappings, relative))
        .toThrow(MaskTermSurvivedError);
    }
  });
});

describe("L6: name hint counts case, width and kanji-part variants", () => {
  it("counts partial and differently written names", () => {
    const hints = participantNameHints([
      msg("田中太郎", "田中さんは元気？ 太郎って呼んで"),
      msg("Hanako Sato", "hanako です。ＨａｎａｋｏＳａｔｏ。HANAKO SATO"),
    ]);
    expect(hints.partialNameMessages).toBe(2);
  });
});
