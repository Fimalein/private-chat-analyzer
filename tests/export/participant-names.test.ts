/** #50 review finding: participant names inside message text (fabricated only). */
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { buildChatGptExportPack } from "@/lib/export/chatgpt-pack";
import { participantNameHints } from "@/lib/export/review-notices";

const msg = (index: number, sender: string, content: string): ChatMessage => ({
  id: `synthetic-${index}`,
  platform: "line",
  timestamp: Date.UTC(2026, 0, 1) + index * 60_000,
  senderId: sender,
  senderName: sender,
  content,
  type: "text",
});

const messages = [
  msg(0, "Fakeo Testname", "Hi 架空花子, it's Fakeo Testname here"),
  msg(1, "架空花子", "Fakeo Testnameさん、了解！ Fakeo also said ok"),
  msg(2, "Fakeo Testname", "PERSON_A stays PERSON_A"),
];

describe("participant names in exported message text", () => {
  it("replaces exact display names with the speaker alias in all four files", () => {
    const pack = buildChatGptExportPack(messages, [], { dateMode: { mode: "relative_day" } });
    const all = pack.files.map(file => file.content).join("\n");
    expect(all).not.toContain("Fakeo Testname");
    expect(all).not.toContain("架空花子");
    const jsonl = pack.files.find(file => file.name === "chat_redacted.jsonl")!.content
      .trim().split("\n").map(line => JSON.parse(line));
    expect(jsonl[0]).toMatchObject({ sender: "PERSON_A", content: "Hi PERSON_B, it's PERSON_A here" });
    expect(jsonl[1]).toMatchObject({ sender: "PERSON_B", content: "PERSON_Aさん、了解！ Fakeo also said ok" });
    expect(jsonl[2].content).toBe("PERSON_A stays PERSON_A");
  });

  it("keeps the swapped observer variant consistent with replaced names", () => {
    const pack = buildChatGptExportPack(messages, [], { dateMode: { mode: "relative_day" }, observerVariant: "swapped" });
    const first = JSON.parse(pack.files.find(file => file.name === "chat_redacted.jsonl")!.content.split("\n")[0]);
    expect(first).toMatchObject({ sender: "PERSON_B", content: "Hi PERSON_A, it's PERSON_B here" });
  });

  it("does not replace single-character names", () => {
    const pack = buildChatGptExportPack([msg(0, "A", "A plan"), msg(1, "B", "ok")], [], { dateMode: { mode: "relative_day" } });
    const first = JSON.parse(pack.files.find(file => file.name === "chat_redacted.jsonl")!.content.split("\n")[0]);
    expect(first.content).toBe("A plan");
  });

  it("counts messages with full names and with leftover name parts", () => {
    expect(participantNameHints(messages)).toEqual({ fullNameMessages: 2, partialNameMessages: 1 });
    expect(participantNameHints([msg(0, "PERSON_A", "hi"), msg(1, "PERSON_B", "hi")]))
      .toEqual({ fullNameMessages: 0, partialNameMessages: 0 });
  });
});
