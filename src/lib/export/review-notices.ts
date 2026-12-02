/**
 * Review hints for LINE placeholders whose exported text format is not
 * verified. LINE may write details (place names, addresses, map links, contact
 * names) after a tag such as [位置情報] or [連絡先]. These hints only ask the
 * person to look; they never change or remove content and prove nothing.
 */
import type { ChatMessage } from "@/lib/chat-types";
import { neutralizeExportSpeakers, speakerNameReplacer } from "@/lib/export/observer-speakers";
import { foldForMaskCheck } from "@/lib/privacy/mask-terms";
import { appPlaceholderPattern } from "@/lib/privacy/placeholders";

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
const HAN_ONLY = /^\p{Script=Han}+$/u;

/** Parts of a display name worth looking for: split pieces and kanji halves. */
function nameParts(name: string): string[] {
  const parts = name.split(NAME_PART_SPLIT);
  const chars = [...name];
  if (HAN_ONLY.test(name) && chars.length >= 3) {
    parts.push(chars.slice(0, 2).join(""));
    if (chars.length >= 4) parts.push(chars.slice(-2).join(""));
  }
  return parts.filter(part => [...part].length >= 2);
}

/**
 * Participant-name hints for the selected, mapped messages.
 * - fullNameMessages: messages where a display name will be replaced with a
 *   PERSON_* alias in the export.
 * - partialNameMessages: messages that, after that replacement, still contain
 *   a display name or part of one in any letter case, width or kana form (a
 *   given name alone, a short name inside another word, HANAKO for Hanako).
 * `otherParticipantNames` are mapped names of participants who may have no
 * message in the selection. Nicknames are not detected.
 */
export function participantNameHints(
  messages: readonly ChatMessage[],
  otherParticipantNames: readonly string[] = [],
): {
  fullNameMessages: number;
  partialNameMessages: number;
} {
  const { replace, names } = speakerNameReplacer(messages, neutralizeExportSpeakers(messages), otherParticipantNames);
  if (names.length === 0) return { fullNameMessages: 0, partialNameMessages: 0 };
  const targets = [...new Set(names.flatMap(name => [name, ...nameParts(name)]).map(foldForMaskCheck))]
    .filter(target => [...target].length >= 2);
  const placeholders = appPlaceholderPattern();
  let fullNameMessages = 0;
  let partialNameMessages = 0;
  for (const message of messages) {
    const replaced = replace(message.content);
    if (replaced !== message.content) fullNameMessages++;
    const rest = foldForMaskCheck(replaced.replace(placeholders, " "));
    if (targets.some(target => rest.includes(target))) partialNameMessages++;
  }
  return { fullNameMessages, partialNameMessages };
}
