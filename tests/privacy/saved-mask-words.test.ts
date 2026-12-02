import { describe, expect, it } from "vitest";
import { maskTermMappings } from "@/lib/privacy/mask-terms";
import {
  conversationKey, forgetAllMaskWords, loadMaskWords, MASK_WORDS_STORE_KEY, mergeRestoredMaskWords,
  readSavePreference, saveMaskWords, writeSavePreference,
} from "@/lib/privacy/saved-mask-words";
import type { EntityMapping } from "@/lib/privacy/types";

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

describe("saved mask words (fabricated names only)", () => {
  it("keys conversations by an order-independent hash that does not contain the names", async () => {
    const a = await conversationKey(["Synthetic Taro", "Synthetic Hana"]);
    const b = await conversationKey(["Synthetic Hana", "Synthetic Taro", null]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(await conversationKey(["Synthetic Taro", "Someone Else"]));
    expect(await conversationKey([null, ""])).toBeNull();
  });

  it("saves only mask-word mappings and restores them for the same key", async () => {
    const storage = fakeStorage();
    const key = await conversationKey(["Synthetic Taro", "Synthetic Hana"]);
    const mask = maskTermMappings("架空タロウ", "person", []);
    const other: EntityMapping = { source: "fake@example.test", replacement: "EMAIL_1", kind: "other" };
    saveMaskWords(storage, key, [...mask, other]);
    expect(loadMaskWords(storage, key)).toEqual(mask);
    expect(storage.data.get(MASK_WORDS_STORE_KEY)).not.toContain("example.test");
    expect(storage.data.get(MASK_WORDS_STORE_KEY)).not.toContain("Synthetic Taro");
  });

  it("deletes the entry when the last mask word is removed, and forgets everything on request", async () => {
    const storage = fakeStorage();
    const key = await conversationKey(["Synthetic Taro", "Synthetic Hana"]);
    saveMaskWords(storage, key, maskTermMappings("架空タロウ", "person", []));
    saveMaskWords(storage, key, []);
    expect(storage.data.has(MASK_WORDS_STORE_KEY)).toBe(false);
    saveMaskWords(storage, key, maskTermMappings("架空タロウ", "person", []));
    forgetAllMaskWords(storage);
    expect(loadMaskWords(storage, key)).toEqual([]);
  });

  it("ignores tampered or malformed storage", async () => {
    const storage = fakeStorage();
    const key = (await conversationKey(["Synthetic Taro"]))!;
    storage.setItem(MASK_WORDS_STORE_KEY, JSON.stringify({ version: 1, entries: {
      [key]: { updatedAt: 1, mappings: [
        { source: "x", replacement: "EMAIL_1", kind: "other" },
        { source: "", replacement: "NAME_1", kind: "person" },
        { source: "ok", replacement: "NAME_2", kind: "person" },
      ] },
      "not-a-hash": { updatedAt: 1, mappings: [{ source: "y", replacement: "NAME_3", kind: "person" }] },
    } }));
    expect(loadMaskWords(storage, key)).toEqual([{ source: "ok", replacement: "NAME_2", kind: "person" }]);
    storage.setItem(MASK_WORDS_STORE_KEY, "{not json");
    expect(loadMaskWords(storage, key)).toEqual([]);
  });

  it("does nothing without a key or storage", () => {
    expect(() => saveMaskWords(null, "a".repeat(64), maskTermMappings("架空", "person", []))).not.toThrow();
    expect(loadMaskWords(fakeStorage(), null)).toEqual([]);
  });

  it("remembers the on/off preference (on by default)", () => {
    const storage = fakeStorage();
    expect(readSavePreference(storage)).toBe(true);
    writeSavePreference(storage, false);
    expect(readSavePreference(storage)).toBe(false);
    writeSavePreference(storage, true);
    expect(readSavePreference(storage)).toBe(true);
  });

  it("merges restored words without overriding the current session", () => {
    const current = maskTermMappings("架空タロウ", "person", []);
    const saved = [...maskTermMappings("架空タロウ", "person", []), ...maskTermMappings("架空駅", "location", [])];
    const merged = mergeRestoredMaskWords(current, saved);
    expect(merged.added).toBe(1);
    expect(merged.mappings.filter(m => m.replacement === "PLACE_1").length).toBeGreaterThan(0);
  });
});
