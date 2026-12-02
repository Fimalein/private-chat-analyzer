import type { ChatMessage } from "@/lib/chat-types";

/**
 * Blind *export speaker metadata* to the local uploader's role. Never infer
 * which participant is operating the browser or which side is the user.
 *
 * Explicitly configured PERSON_A, PERSON_B ... placeholders are preserved
 * where unique, because the message body may already refer to them. This
 * avoids breaking their conversational referents. Other labels, including
 * SELF / ME / YOU / original participant names, become role-neutral aliases.
 *
 * Imported text can still contain identifying clues: this is not full
 * anonymization and must be followed by an actual content review.
 */
export function neutralizeExportSpeakers(
  messages: readonly ChatMessage[],
): ChatMessage[] {
  const eligible = (name: string) => /^PERSON_[A-Z](?:[0-9]+)?$/.test(name);
  const byKey = new Map<string, string>();
  const reserved = new Set<string>();
  const counts = new Map<string, number>();

  // Pseudonyms explicitly present in the mapped sender metadata are stable
  // and should not be silently reassigned to a different person.
  for (const message of messages) {
    const key = message.senderId.trim() || message.senderName.trim();
    const display = message.senderName.trim();
    if (eligible(display)) {
      const oldKey = [...byKey.entries()].find(([, value]) => value === display)?.[0];
      if (oldKey === undefined || oldKey === key) {
        byKey.set(key, display);
        reserved.add(display);
      }
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const outputMap = new Map<string, string>();
  const used = new Set<string>();
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let number = 0;
  function unusedAlias(): string {
    while (true) {
      const suffix = number < alphabet.length
        ? alphabet[number]
        : String(number + 1);
      const value = `PERSON_${suffix}`;
      number += 1;
      if (!reserved.has(value) && !used.has(value)) return value;
    }
  }

  // Labels are based only on sender metadata and chronological appearance.
  // No current-user flag, UI orientation, "myself", or participant roles.
  return messages.map(message => {
    const key = message.senderId.trim() || message.senderName.trim();
    let alias = outputMap.get(key);
    if (!alias) {
      const mapped = byKey.get(key);
      alias = mapped && !used.has(mapped) ? mapped : unusedAlias();
      used.add(alias);
      outputMap.set(key, alias);
    }
    return { ...message, senderId: alias, senderName: alias };
  });
}

const MIN_REPLACED_NAME_LENGTH = 2;
const ALIAS_RE = /^PERSON_[A-Z](?:[0-9]+)?$/;
const HONORIFICS_AFTER = "さん|ちゃん|くん|君|様|さま|先輩|先生";
// Anything shaped like an inserted placeholder (PERSON_A, EMAIL_1, NAME_10,
// [REDACTED_PHONE]) is consumed first and left untouched.
const PLACEHOLDER_SHAPE = String.raw`\[[A-Z][A-Z0-9_]*\]|(?<![A-Za-z0-9_])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?![A-Za-z0-9_])`;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function codePointLength(value: string) {
  return [...value].length;
}

/**
 * Short names collide with ordinary words (あや in あやまる, Al in Also), so
 * they are replaced only when they stand alone or carry an honorific. Longer
 * names are replaced wherever they appear.
 */
function namePattern(name: string) {
  const escaped = escapeRegExp(name);
  const length = codePointLength(name);
  if (/^[A-Za-z0-9]+$/.test(name) && length <= 3) {
    return `(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`;
  }
  if (/^[぀-ゟ゠-ヿ]+$/u.test(name) && length <= 2) {
    return String.raw`(?<![\p{L}\p{N}])${escaped}(?=$|[^\p{L}\p{N}]|${HONORIFICS_AFTER})`;
  }
  return escaped;
}

/**
 * Build a function that replaces participant display names/IDs in message
 * text with the role-neutral alias of that speaker. `prepared` and
 * `neutralized` are the same messages before and after
 * neutralizeExportSpeakers. `otherParticipantNames` lists (already mapped)
 * names of participants who may have no message in the selection; they get an
 * unused PERSON_* alias so their names do not stay in the text.
 *
 * Single-character names are never replaced. Nicknames, partial names and
 * short names inside longer words are not replaced and need human review.
 */
export function speakerNameReplacer(
  prepared: readonly ChatMessage[],
  neutralized: readonly ChatMessage[],
  otherParticipantNames: readonly string[] = [],
): { replace: (content: string) => string; names: string[] } {
  if (prepared.length !== neutralized.length) throw new Error("SPEAKER_NAME_REPLACEMENT_MISMATCH");
  const aliasByName = new Map<string, string>();
  const usedAliases = new Set<string>();
  const usable = (name: string) => name && !ALIAS_RE.test(name) && codePointLength(name) >= MIN_REPLACED_NAME_LENGTH;
  prepared.forEach((message, index) => {
    const alias = neutralized[index].senderName;
    usedAliases.add(alias);
    for (const raw of [message.senderName, message.senderId]) {
      const name = raw.trim();
      if (usable(name) && name !== alias && !aliasByName.has(name)) aliasByName.set(name, alias);
    }
  });
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let next = 0;
  for (const raw of otherParticipantNames) {
    const name = raw.trim();
    if (ALIAS_RE.test(name)) { usedAliases.add(name); continue; }
    if (!usable(name) || aliasByName.has(name)) continue;
    let alias = "";
    do {
      alias = `PERSON_${next < alphabet.length ? alphabet[next] : String(next + 1)}`;
      next += 1;
    } while (usedAliases.has(alias));
    usedAliases.add(alias);
    aliasByName.set(name, alias);
  }
  const names = [...aliasByName.keys()];
  if (names.length === 0) return { replace: content => content, names };
  // One pass, placeholders first and then longest name first, so neither an
  // existing placeholder nor an inserted alias is ever rewritten.
  const pattern = new RegExp(
    [PLACEHOLDER_SHAPE, ...[...names].sort((a, b) => b.length - a.length).map(namePattern)].join("|"),
    "gu",
  );
  return {
    replace: content => content.replace(pattern, match => aliasByName.get(match) ?? match),
    names,
  };
}

export function replaceSpeakerNamesInContent(
  prepared: readonly ChatMessage[],
  neutralized: readonly ChatMessage[],
  otherParticipantNames: readonly string[] = [],
): ChatMessage[] {
  const { replace } = speakerNameReplacer(prepared, neutralized, otherParticipantNames);
  return neutralized.map(message => {
    const content = replace(message.content);
    return content === message.content ? message : { ...message, content };
  });
}
