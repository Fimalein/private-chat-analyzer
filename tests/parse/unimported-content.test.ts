/**
 * #50 unsupported-content disclosure (fabricated data only): content the
 * importer cannot read must stay visible as a placeholder, never vanish
 * silently, and must not carry its unimported details into the export.
 */
import { describe, expect, it } from "vitest";
import { parseMetaChat, parseTelegramChat } from "@/lib/parse";
import { buildChatGptExportPack } from "@/lib/export/chatgpt-pack";
import { UNIMPORTED_FILE_PLACEHOLDER } from "@/lib/parse/meta";
import { TELEGRAM_UNIMPORTED_PLACEHOLDERS } from "@/lib/parse/telegram";

const meta = (messages: unknown[]) => JSON.stringify({
  participants: [{ name: "userA" }, { name: "userB" }],
  messages,
});
const telegram = (messages: unknown[]) => JSON.stringify({ messages });
const tg = (id: number, from: "a" | "b", extra: Record<string, unknown>) => ({
  id,
  type: "message",
  date_unixtime: String(1748541000 + id * 60),
  from: from === "a" ? "Synthetic A" : "Synthetic B",
  from_id: from === "a" ? "user-a" : "user-b",
  text: "",
  ...extra,
});

describe("Meta unimported content (synthetic)", () => {
  it("keeps text written next to a shared link", () => {
    const chat = parseMetaChat(meta([
      { sender_name: "userA", timestamp_ms: 1700000000000, content: "これ見て", share: { link: "https://example.test/post/fake" } },
      { sender_name: "userB", timestamp_ms: 1700000001000, content: "ok" },
    ]));
    expect(chat.messages[0]).toMatchObject({ type: "text", content: "これ見て\nhttps://example.test/post/fake" });
  });

  it("does not duplicate a link already in the text", () => {
    const chat = parseMetaChat(meta([
      { sender_name: "userA", timestamp_ms: 1700000000000, content: "see https://example.test/a", share: { link: "https://example.test/a" } },
      { sender_name: "userB", timestamp_ms: 1700000001000, content: "ok" },
    ]));
    expect(chat.messages[0].content).toBe("see https://example.test/a");
  });

  it("keeps a placeholder for file-only messages instead of dropping them", () => {
    const chat = parseMetaChat(meta([
      { sender_name: "userA", timestamp_ms: 1700000000000, files: [{ uri: "messages/inbox/fake/files/FAKE_secret_plan.pdf" }] },
      { sender_name: "userB", timestamp_ms: 1700000001000, content: "caption text", files: [{ uri: "files/fake.zip" }] },
    ]));
    expect(chat.messages.map(m => [m.type, m.content])).toEqual([
      ["system", UNIMPORTED_FILE_PLACEHOLDER],
      ["text", "caption text"],
      ["system", UNIMPORTED_FILE_PLACEHOLDER],
    ]);
    expect(JSON.stringify(chat.messages)).not.toContain("FAKE_secret_plan");
  });

  it("treats gifs as stickers without duplicating caption text", () => {
    const chat = parseMetaChat(meta([
      { sender_name: "userA", timestamp_ms: 1700000000000, content: "lol", gifs: [{ uri: "gifs/fake.gif" }] },
      { sender_name: "userB", timestamp_ms: 1700000001000, content: "ok" },
    ]));
    expect(chat.messages.slice(0, 2).map(m => [m.type, m.content])).toEqual([["text", "lol"], ["sticker", ""]]);
  });
});

describe("Telegram unimported content (synthetic)", () => {
  const raw = telegram([
    tg(1, "a", { text: "hello" }),
    tg(2, "b", { contact_information: { first_name: "Fake", phone_number: "+81 90-0000-0000" } }),
    tg(3, "a", { location_information: { latitude: 35.0, longitude: 139.0 } }),
    tg(4, "b", { poll: { question: "FAKE_POLL_QUESTION", answers: [] } }),
    tg(5, "a", { media_type: "voice_message", duration_seconds: 3 }),
    tg(6, "b", {}),
  ]);

  it("keeps contact, location, poll and file-less media as placeholders and still drops empty shells", () => {
    const chat = parseTelegramChat(raw);
    expect(chat.messages.map(m => [m.type, m.content])).toEqual([
      ["text", "hello"],
      ["system", TELEGRAM_UNIMPORTED_PLACEHOLDERS.contact],
      ["system", TELEGRAM_UNIMPORTED_PLACEHOLDERS.location],
      ["system", TELEGRAM_UNIMPORTED_PLACEHOLDERS.poll],
      ["system", TELEGRAM_UNIMPORTED_PLACEHOLDERS.other],
    ]);
  });

  it("does not carry unimported details into any of the four export files", () => {
    const chat = parseTelegramChat(raw);
    const pack = buildChatGptExportPack(chat.messages, [], { dateMode: { mode: "relative_day" } });
    const all = pack.files.map(f => f.content).join("\n");
    for (const placeholder of Object.values(TELEGRAM_UNIMPORTED_PLACEHOLDERS).slice(0, 3)) {
      expect(all).toContain(placeholder);
    }
    expect(all).not.toContain("0000-0000");
    expect(all).not.toContain("139");
    expect(all).not.toContain("FAKE_POLL_QUESTION");
    const index = JSON.parse(pack.files.find(f => f.name === "analysis_index.json")!.content);
    expect(index.contentLimitations.unimportedDetailsShownAsPlaceholders).toBe(true);
    expect(index.contentLimitations.messageTypeLabelsApproximate).toBe(true);
  });
});
