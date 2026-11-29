/**
 * Review hints for LINE placeholders whose exported text format is not
 * verified. LINE may write details (place names, addresses, map links, contact
 * names) after a tag such as [位置情報] or [連絡先]. These hints only ask the
 * person to look; they never change or remove content and prove nothing.
 */
import type { ChatMessage } from "@/lib/chat-types";

const LOCATION_TAG = /^\s*(?:\[位置情報\]|\[位置\]|\[Location\])/i;
const MAP_LINK = /\b(?:https?:\/\/)?(?:maps\.google\.[a-z.]+|(?:www\.)?google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)\b/i;
const CONTACT_TAG = /^\s*(?:\[連絡先\]|\[Contact\])/i;

export type DetailReviewHints = {
  /** Messages that look like a shared location or contain a map link. */
  location: number;
  /** Messages that look like a shared contact card. */
  contact: number;
};

export function detailReviewHints(messages: readonly ChatMessage[]): DetailReviewHints {
  let location = 0;
  let contact = 0;
  for (const message of messages) {
    const content = message.content;
    if (LOCATION_TAG.test(content) || MAP_LINK.test(content)) location++;
    else if (CONTACT_TAG.test(content)) contact++;
  }
  return { location, contact };
}

const NAME_PART_SPLIT = /[\s　・･._\-/|]+/u;

/**
 * Participant-name hints for the selected, mapped messages. Exact display
 * names are replaced with PERSON_* aliases in the export; this counts messages
 * that still contain a *part* of a display name (for example a given name
 * written alone). Nicknames and names without separators are not detected.
 */
export function participantNameHints(messages: readonly ChatMessage[]): {
  fullNameMessages: number;
  partialNameMessages: number;
} {
  const names = [...new Set(messages.flatMap(m => [m.senderName.trim(), m.senderId.trim()]))]
    .filter(name => [...name].length >= 2 && !/^PERSON_[A-Z0-9]+$/.test(name));
  if (names.length === 0) return { fullNameMessages: 0, partialNameMessages: 0 };
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const full = new RegExp(names.sort((a, b) => b.length - a.length).map(escape).join("|"), "u");
  const fullGlobal = new RegExp(full.source, "gu");
  const parts = [...new Set(names.flatMap(name => name.split(NAME_PART_SPLIT)))]
    .filter(part => [...part].length >= 2 && !names.includes(part));
  const partial = parts.length
    ? new RegExp(parts.sort((a, b) => b.length - a.length).map(escape).join("|"), "iu")
    : null;
  let fullNameMessages = 0;
  let partialNameMessages = 0;
  for (const message of messages) {
    if (full.test(message.content)) fullNameMessages++;
    if (partial?.test(message.content.replace(fullGlobal, " "))) partialNameMessages++;
  }
  return { fullNameMessages, partialNameMessages };
}
