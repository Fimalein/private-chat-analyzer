/**
 * Questions and replies for two-person chats (#55 Phase 1). Deterministic and
 * local. A "question" is a text message containing ? or ？ outside URLs. A
 * question "got a reply" when the other person sent any message within 24
 * hours after it. A reply is not necessarily an answer, and questions written
 * without a question mark are not detected. Returns counts and durations only.
 */
import type { ChatMessage } from "@/lib/chat-types";
import { MAX_REPLY_GAP_MS } from "@/lib/analysis/conversation-flow";

export type QuestionStats = {
  messages: number;
  questions: number;
  replied: number;
  medianReplyMs: number | null;
};

export type QuestionSummary = {
  available: boolean;
  people: [QuestionStats, QuestionStats];
};

const URL_RE = /https?:\/\/\S+/giu;
const QUESTION_RE = /[?？]/u;

export function isQuestion(message: ChatMessage) {
  return message.type === "text" && QUESTION_RE.test(message.content.replace(URL_RE, " "));
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function deriveQuestionSummary(
  messages: readonly ChatMessage[],
  usernameA: string | null,
  usernameB: string | null,
): QuestionSummary {
  const blank = (): QuestionStats => ({ messages: 0, questions: 0, replied: 0, medianReplyMs: null });
  const empty: QuestionSummary = { available: false, people: [blank(), blank()] };
  if (!usernameA || !usernameB) return empty;
  const indexOf = (m: ChatMessage): 0 | 1 | null =>
    m.senderName === usernameA || m.senderId === usernameA ? 0
      : m.senderName === usernameB || m.senderId === usernameB ? 1 : null;

  const sorted = messages
    .filter(m => m.type !== "system" && indexOf(m) !== null)
    .sort((a, b) => a.timestamp - b.timestamp);
  if (sorted.length === 0) return empty;

  const people: [QuestionStats, QuestionStats] = [blank(), blank()];
  const gaps: [number[], number[]] = [[], []];
  // nextFrom[i][s] = timestamp of the first message by speaker s after index i.
  const nextFrom: [number | null, number | null][] = new Array(sorted.length);
  const upcoming: [number | null, number | null] = [null, null];
  for (let i = sorted.length - 1; i >= 0; i--) {
    nextFrom[i] = [upcoming[0], upcoming[1]];
    upcoming[indexOf(sorted[i])!] = sorted[i].timestamp;
  }

  sorted.forEach((message, i) => {
    const who = indexOf(message)!;
    const person = people[who];
    person.messages++;
    if (!isQuestion(message)) return;
    person.questions++;
    const reply = nextFrom[i][who === 0 ? 1 : 0];
    if (reply !== null && reply - message.timestamp <= MAX_REPLY_GAP_MS) {
      person.replied++;
      gaps[who].push(reply - message.timestamp);
    }
  });
  people[0].medianReplyMs = median(gaps[0]);
  people[1].medianReplyMs = median(gaps[1]);
  return { available: true, people };
}
