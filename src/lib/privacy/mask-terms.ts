/**
 * User-registered mask terms (nicknames, third-party names, places, schools,
 * companies) for the reviewed export. Terms become local EntityMappings such
 * as NAME_1 / PLACE_1, so they flow through the existing pseudonymization and
 * approval snapshot. The registered list itself is never exported.
 */
import type { ChatMessage } from "@/lib/chat-types";
import { appPlaceholderPattern } from "@/lib/privacy/placeholders";
import type { EntityKind, EntityMapping } from "@/lib/privacy/types";

export type MaskTermKind = "person" | "location" | "school" | "company" | "other";

export const MASK_TERM_PREFIX: Record<MaskTermKind, string> = {
  person: "NAME",
  location: "PLACE",
  school: "SCHOOL",
  company: "ORG",
  other: "TERM",
};

const MASK_REPLACEMENT_RE = /^(?:NAME|PLACE|SCHOOL|ORG|TERM)_\d+$/;
// Invisible format characters, variation selectors and combining marks are
// removed before comparing, so they cannot hide a registered word.
const INVISIBLE = /[\p{Cf}\p{M}]/gu;
export const MIN_MASK_TERM_LENGTH = 2;

export class MaskTermSurvivedError extends Error {
  constructor(readonly terms: readonly string[]) {
    super("EXPORT_BLOCKED_MASK_TERM");
    this.name = "MaskTermSurvivedError";
  }
}

function toHiragana(value: string) {
  return value.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function toKatakana(value: string) {
  return value.replace(/[ぁ-ゖ]/g, ch => String.fromCharCode(ch.charCodeAt(0) + 0x60));
}

/** Folding used only to *detect* surviving terms: NFKC, kana, case, zero-width. */
export function foldForMaskCheck(value: string) {
  return toHiragana(value.normalize("NFKC").replace(INVISIBLE, "")).toLowerCase();
}

export function isMaskTermMapping(mapping: EntityMapping) {
  return MASK_REPLACEMENT_RE.test(mapping.replacement);
}

/** Spelling variants registered together with a term (same replacement). */
export function maskTermVariants(term: string): string[] {
  const base = term.normalize("NFKC").trim();
  const variants = new Set([term.trim(), base, toHiragana(base), toKatakana(base)]);
  if (/[A-Za-z]/.test(base)) {
    variants.add(base.toLowerCase());
    variants.add(base.toUpperCase());
    variants.add(base.charAt(0).toUpperCase() + base.slice(1).toLowerCase());
  }
  return [...variants].filter(value => [...value].length >= MIN_MASK_TERM_LENGTH);
}

function nextReplacement(kind: MaskTermKind, mappings: readonly EntityMapping[]) {
  const prefix = MASK_TERM_PREFIX[kind];
  const used = new Set(mappings.map(mapping => mapping.replacement));
  for (let n = 1; ; n++) {
    const candidate = `${prefix}_${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/**
 * Mappings to add for a new term (all spelling variants share one
 * replacement and familyId). Returns [] for a term that is too short or
 * already registered.
 */
export function maskTermMappings(
  term: string,
  kind: MaskTermKind,
  existing: readonly EntityMapping[],
): EntityMapping[] {
  const variants = maskTermVariants(term);
  if (variants.length === 0) return [];
  const known = new Set(existing.map(mapping => mapping.source));
  if (variants.every(variant => known.has(variant))) return [];
  // A new spelling of an already registered word (ﾀｯｸﾝ for たっくん) keeps
  // the same replacement so the export still refers to one person or place.
  const folded = foldForMaskCheck(term);
  const sameWord = existing.find(mapping => isMaskTermMapping(mapping) && foldForMaskCheck(mapping.source) === folded);
  const replacement = sameWord?.replacement ?? nextReplacement(kind, existing);
  const familyKind = (sameWord?.kind as MaskTermKind | undefined) ?? kind;
  return variants
    .filter(variant => !known.has(variant))
    .map(source => ({ source, replacement, kind: familyKind as EntityKind, familyId: replacement }));
}

/**
 * Registered terms that still appear in exported message text under any
 * folded spelling (full/half width, kana, case). Placeholders are ignored.
 */
export function survivingMaskTerms(
  contents: readonly string[],
  mappings: readonly EntityMapping[],
): string[] {
  const terms = new Map<string, string>();
  for (const mapping of mappings) {
    if (!isMaskTermMapping(mapping)) continue;
    const folded = foldForMaskCheck(mapping.source);
    if ([...folded].length >= MIN_MASK_TERM_LENGTH && !terms.has(folded)) terms.set(folded, mapping.source);
  }
  if (terms.size === 0) return [];
  const placeholders = appPlaceholderPattern();
  const found = new Set<string>();
  for (const content of contents) {
    const folded = foldForMaskCheck(content.replace(placeholders, " "));
    for (const [term, source] of terms) if (folded.includes(term)) found.add(source);
  }
  return [...found];
}

const HONORIFICS = new Set(["くん", "君", "ちゃん", "さん", "先輩", "せんぱい", "先生", "せんせい", "様", "さま"]);
const PARTICLES = new Set(["は", "が", "を", "に", "で", "と", "も", "の", "へ", "や", "か", "ね", "よ", "な", "わ"]);
const STRONG_STEM_RE = /^[\p{Script=Han}\p{Script=Katakana}ーA-Za-z]{2,}$/u;
const KANJI_OR_KATAKANA_RE = /^[\p{Script=Han}\p{Script=Katakana}ー]+$/u;
const HIRAGANA_CHAR_RE = /^[\u3041-\u3096ー]$/u;
const CANDIDATE_STOP = new Set(["みんな", "皆", "店員", "運転手", "お客", "相手", "大家", "隣"]);

let candidateSegmenter: Intl.Segmenter | null | undefined;
function getCandidateSegmenter() {
  if (candidateSegmenter !== undefined) return candidateSegmenter;
  try { candidateSegmenter = new Intl.Segmenter("ja", { granularity: "word" }); }
  catch { candidateSegmenter = null; }
  return candidateSegmenter;
}

/**
 * Name-like candidates in the selected messages: a word followed by an
 * honorific (〇〇くん, 〇〇さん, 〇〇先輩…), found with the browser's Japanese
 * word segmenter. Kanji/katakana stems of 2+ characters are offered alone so
 * "田中" also covers "田中さん"; hiragana nicknames keep the honorific
 * ("たっくん"). A hint only; nothing is masked until the user adds it.
 */
export function suggestMaskCandidates(
  messages: readonly ChatMessage[],
  existing: readonly EntityMapping[],
  limit = 10,
): { term: string; count: number }[] {
  const segmenter = getCandidateSegmenter();
  if (!segmenter) return [];
  const known = new Set(existing.map(mapping => foldForMaskCheck(mapping.source)));
  const counts = new Map<string, number>();
  for (const message of messages) {
    if (message.type !== "text" || !message.content) continue;
    const tokens = [...segmenter.segment(message.content.normalize("NFKC"))].map(item => item.segment);
    tokens.forEach((token, index) => {
      if (!HONORIFICS.has(token) || index === 0) return;
      const previous = tokens[index - 1];
      let term = "";
      if (STRONG_STEM_RE.test(previous)) {
        term = previous;
      } else if (KANJI_OR_KATAKANA_RE.test(previous)) {
        // Unknown names may split into short kanji pieces (架空|田); join them
        // back up to 4 characters so a preceding word (昨日) is not included.
        let stem = previous;
        for (let j = index - 2; j >= 0; j--) {
          const piece = tokens[j];
          if (!KANJI_OR_KATAKANA_RE.test(piece) || [...stem + piece].length > 4) break;
          stem = piece + stem;
        }
        if ([...stem].length >= 2) term = stem;
      } else {
        // Join single hiragana fragments (た|っ + くん) back to the particle.
        let stem = "";
        for (let j = index - 1; j >= 0 && stem.length < 4; j--) {
          const piece = tokens[j];
          if (!HIRAGANA_CHAR_RE.test(piece) || PARTICLES.has(piece)) break;
          stem = piece + stem;
        }
        if (stem) term = stem + token;
      }
      if (!term || CANDIDATE_STOP.has(term) || /^(?:PERSON|NAME)_/.test(term)) return;
      if ([...term].length < MIN_MASK_TERM_LENGTH || known.has(foldForMaskCheck(term))) return;
      counts.set(term, (counts.get(term) ?? 0) + 1);
    });
  }
  return [...counts.entries()]
    .map(([term, count]) => ({ term, count }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, limit);
}
