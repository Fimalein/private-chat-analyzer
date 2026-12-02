/**
 * Optional on-device memory of mask words, so the same conversation does not
 * need them typed again. Only mask-word mappings (NAME_n, PLACE_n…) are kept,
 * never messages, Privacy Review decisions or other mappings.
 *
 * Entries are keyed by a SHA-256 hash of the conversation's participant
 * names, so the storage key alone does not say who the chat is with. The
 * stored words themselves are readable by anyone who can open this browser
 * profile; the UI says so and offers a switch and a delete button. Without
 * Web Crypto (for example plain-HTTP LAN testing), nothing is saved.
 */
import { isMaskTermMapping } from "@/lib/privacy/mask-terms";
import type { EntityKind, EntityMapping } from "@/lib/privacy/types";

export const MASK_WORDS_STORE_KEY = "chatstory-mask-words-v1";
export const MASK_WORDS_SAVE_PREF_KEY = "chatstory-mask-words-save";
const HASH_CONTEXT = "chatstory/mask-words/v1";
const MAX_ENTRIES = 50;
const MAX_MAPPINGS_PER_ENTRY = 500;
const KINDS = new Set<EntityKind>(["person", "location", "school", "company", "medical", "event", "secret", "other"]);

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type StoredEntry = { updatedAt: number; mappings: EntityMapping[] };
type Store = { version: 1; entries: Record<string, StoredEntry> };

/** Hash of the participant pair; null when Web Crypto is unavailable. */
export async function conversationKey(participants: readonly (string | null | undefined)[]): Promise<string | null> {
  const names = [...new Set(participants.map(name => name?.trim() ?? "").filter(Boolean))].sort();
  if (names.length === 0) return null;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const bytes = new TextEncoder().encode(JSON.stringify([HASH_CONTEXT, names]));
    const digest = await subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

function isValidMapping(value: unknown): value is EntityMapping {
  if (!value || typeof value !== "object") return false;
  const mapping = value as Record<string, unknown>;
  return typeof mapping.source === "string" && mapping.source.trim().length > 0 && mapping.source.length <= 200 &&
    typeof mapping.replacement === "string" && typeof mapping.kind === "string" && KINDS.has(mapping.kind as EntityKind) &&
    (mapping.familyId === undefined || typeof mapping.familyId === "string") &&
    isMaskTermMapping(mapping as EntityMapping);
}

function readStore(storage: StorageLike | null): Store {
  const empty: Store = { version: 1, entries: {} };
  if (!storage) return empty;
  try {
    const parsed = JSON.parse(storage.getItem(MASK_WORDS_STORE_KEY) ?? "null") as unknown;
    if (!parsed || typeof parsed !== "object" || (parsed as Store).version !== 1) return empty;
    const entries: Record<string, StoredEntry> = {};
    for (const [key, entry] of Object.entries((parsed as Store).entries ?? {})) {
      if (!/^[0-9a-f]{64}$/.test(key) || !entry || !Array.isArray(entry.mappings)) continue;
      const mappings = entry.mappings.filter(isValidMapping).slice(0, MAX_MAPPINGS_PER_ENTRY)
        .map(({ source, replacement, kind, familyId }) => ({ source, replacement, kind, ...(familyId ? { familyId } : {}) }));
      if (mappings.length) entries[key] = { updatedAt: Number(entry.updatedAt) || 0, mappings };
    }
    return { version: 1, entries };
  } catch {
    return empty;
  }
}

function writeStore(storage: StorageLike | null, store: Store) {
  if (!storage) return;
  try {
    if (Object.keys(store.entries).length === 0) storage.removeItem(MASK_WORDS_STORE_KEY);
    else storage.setItem(MASK_WORDS_STORE_KEY, JSON.stringify(store));
  } catch {
    // Storage full or blocked: saving is a convenience, never required.
  }
}

/** Saved mask-word mappings for a conversation key, or []. */
export function loadMaskWords(storage: StorageLike | null, key: string | null): EntityMapping[] {
  if (!key) return [];
  return readStore(storage).entries[key]?.mappings ?? [];
}

/** Save the mask-word subset of `mappings`; an empty subset deletes the entry. */
export function saveMaskWords(
  storage: StorageLike | null,
  key: string | null,
  mappings: readonly EntityMapping[],
  now = Date.now(),
) {
  if (!key) return;
  const store = readStore(storage);
  const maskWords = mappings.filter(isMaskTermMapping).slice(0, MAX_MAPPINGS_PER_ENTRY)
    .map(({ source, replacement, kind, familyId }) => ({ source, replacement, kind, ...(familyId ? { familyId } : {}) }));
  if (maskWords.length === 0) delete store.entries[key];
  else store.entries[key] = { updatedAt: now, mappings: maskWords };
  // Keep only the most recently used conversations.
  const keep = Object.entries(store.entries).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, MAX_ENTRIES);
  writeStore(storage, { version: 1, entries: Object.fromEntries(keep) });
}

/** Delete every saved mask word on this device. */
export function forgetAllMaskWords(storage: StorageLike | null) {
  try { storage?.removeItem(MASK_WORDS_STORE_KEY); } catch { /* blocked storage */ }
}

/** Saving is on unless the user turned it off on this device. */
export function readSavePreference(storage: StorageLike | null) {
  try { return storage?.getItem(MASK_WORDS_SAVE_PREF_KEY) !== "off"; } catch { return false; }
}

export function writeSavePreference(storage: StorageLike | null, on: boolean) {
  try {
    if (on) storage?.removeItem(MASK_WORDS_SAVE_PREF_KEY);
    else storage?.setItem(MASK_WORDS_SAVE_PREF_KEY, "off");
  } catch { /* blocked storage */ }
}

/** Add saved mask words that are not already mapped (current session wins). */
export function mergeRestoredMaskWords(current: readonly EntityMapping[], saved: readonly EntityMapping[]) {
  const sources = new Set(current.map(mapping => mapping.source));
  const replacements = new Set(current.map(mapping => mapping.replacement));
  const added = saved.filter(mapping => !sources.has(mapping.source) && !replacements.has(mapping.replacement));
  return { mappings: [...current, ...added], added: new Set(added.map(mapping => mapping.replacement)).size };
}

/** The browser's localStorage, or null where it is unavailable. */
export function browserStorage(): StorageLike | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}
