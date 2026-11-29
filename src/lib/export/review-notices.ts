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
