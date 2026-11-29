/**
 * Light-hearted, deterministic "highlights" for two-person chats. Runs only
 * in the browser. It returns dates, counts, emojis and words — never message
 * text — so the card can be part of a shared dashboard image without quoting
 * the conversation.
 */
import type { ChatMessage } from "@/lib/chat-types";
import { countMessageWords, type WordCount } from "@/lib/words";

export type PersonHighlights = {
  messages: number;
  stickers: number;
  topEmojis: { emoji: string; count: number }[];
};

export type OnThisDay = { yearsAgo: number; dayKey: string; count: number };

export type ChatHighlights = {
  available: boolean;
  first: { dayKey: string; sender: 0 | 1 } | null;
  busiestDay: { dayKey: string; count: number } | null;
  longestStreak: { days: number; startKey: string; endKey: string } | null;
  onThisDay: OnThisDay[];
  people: [PersonHighlights, PersonHighlights];
};

const EMOJI_RE = /\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu;

export function localDayKey(timestamp: number) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, "0")}-${`${d.getDate()}`.padStart(2, "0")}`;
}

function dayNumber(dayKey: string) {
  const [y, m, d] = dayKey.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

function senderIndex(message: ChatMessage, usernameA: string, usernameB: string): 0 | 1 | null {
  if (message.senderName === usernameA || message.senderId === usernameA) return 0;
  if (message.senderName === usernameB || message.senderId === usernameB) return 1;
  return null;
}

function emptyPerson(): PersonHighlights {
  return { messages: 0, stickers: 0, topEmojis: [] };
}

export function deriveChatHighlights(
  messages: readonly ChatMessage[],
  usernameA: string | null,
  usernameB: string | null,
  now: Date = new Date(),
): ChatHighlights {
  const empty: ChatHighlights = {
    available: false, first: null, busiestDay: null, longestStreak: null, onThisDay: [],
    people: [emptyPerson(), emptyPerson()],
  };
  if (!usernameA || !usernameB || messages.length === 0) return empty;

  const sorted = [...messages].sort((a, b) => a.timestamp - b.timestamp);
  const people: [PersonHighlights, PersonHighlights] = [emptyPerson(), emptyPerson()];
  const emojiCounts = [new Map<string, number>(), new Map<string, number>()];
  const perDay = new Map<string, number>();
  let first: ChatHighlights["first"] = null;

  for (const message of sorted) {
    const index = senderIndex(message, usernameA, usernameB);
    if (index === null || message.type === "system") continue;
    if (!first) first = { dayKey: localDayKey(message.timestamp), sender: index };
    const day = localDayKey(message.timestamp);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    const person = people[index];
    person.messages++;
    if (message.type === "sticker") person.stickers++;
    for (const emoji of message.content.match(EMOJI_RE) ?? []) {
      emojiCounts[index].set(emoji, (emojiCounts[index].get(emoji) ?? 0) + 1);
    }
  }
  if (!first) return empty;

  emojiCounts.forEach((counts, index) => {
    people[index].topEmojis = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([emoji, count]) => ({ emoji, count }));
  });

  let busiestDay: ChatHighlights["busiestDay"] = null;
  for (const [dayKey, count] of perDay) {
    if (!busiestDay || count > busiestDay.count || (count === busiestDay.count && dayKey < busiestDay.dayKey)) {
      busiestDay = { dayKey, count };
    }
  }

  let longestStreak: ChatHighlights["longestStreak"] = null;
  const days = [...perDay.keys()].sort();
  let runStart = 0;
  for (let i = 1; i <= days.length; i++) {
    const continues = i < days.length && dayNumber(days[i]) - dayNumber(days[i - 1]) === 1;
    if (continues) continue;
    const length = i - runStart;
    if (!longestStreak || length > longestStreak.days) {
      longestStreak = { days: length, startKey: days[runStart], endKey: days[i - 1] };
    }
    runStart = i;
  }

  const todayKey = localDayKey(now.getTime());
  const monthDay = todayKey.slice(5);
  const thisYear = now.getFullYear();
  const onThisDay = days
    .filter(day => day.slice(5) === monthDay && Number(day.slice(0, 4)) < thisYear)
    .map(dayKey => ({ yearsAgo: thisYear - Number(dayKey.slice(0, 4)), dayKey, count: perDay.get(dayKey) ?? 0 }))
    .sort((a, b) => a.yearsAgo - b.yearsAgo);

  return { available: true, first, busiestDay, longestStreak, onThisDay, people };
}

/**
 * Words one person uses clearly more than the other ("口ぐせ"). A word counts
 * when that person uses it at least `minCount` times and accounts for at least
 * `minShare` of both people's uses. Ranked by count × share.
 */
export function distinctiveWords(
  mine: readonly WordCount[],
  theirs: readonly WordCount[],
  { minCount = 3, minShare = 0.7, limit = 5 } = {},
): (WordCount & { share: number })[] {
  const other = new Map(theirs.map(word => [word.word, word.count]));
  return mine
    .map(word => ({ ...word, share: word.count / (word.count + (other.get(word.word) ?? 0)) }))
    .filter(word => word.count >= minCount && word.share >= minShare)
    .sort((a, b) => b.count * b.share - a.count * a.share || a.word.localeCompare(b.word))
    .slice(0, limit);
}

/** Count both people's words and return each person's distinctive words. */
export function deriveDistinctiveWords(
  messages: ChatMessage[],
  usernameA: string,
  usernameB: string,
) {
  const a = countMessageWords(messages, usernameA);
  const b = countMessageWords(messages, usernameB);
  return [distinctiveWords(a, b), distinctiveWords(b, a)] as const;
}
