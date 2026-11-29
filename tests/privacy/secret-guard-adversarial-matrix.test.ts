/**
 * #50 adversarial synthetic source-to-output matrix for the S0 secret guard.
 *
 * Every value below is FABRICATED. The matrix records three outcomes:
 *  - "blocked":   the standard four-file export must refuse to build.
 *  - "allowed":   ordinary conversation that must not be blocked.
 *  - "known_gap": a credential the guard does NOT currently recognize. These
 *                 assertions keep docs/privacy/secret-guard-coverage-matrix.md
 *                 honest: if detection improves, move the case to "blocked"
 *                 and update the document. A gap is never "safe".
 */
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/chat-types";
import { buildChatGptExportPack } from "@/lib/export/chatgpt-pack";
import type { EntityMapping } from "@/lib/privacy/types";
import { SecretExportBlockedError } from "@/lib/privacy/secret-guard";

type Expectation = "blocked" | "allowed" | "known_gap";
type MatrixCase = { id: string; expect: Expectation; messages: string[] };

const msg = (content: string, index: number): ChatMessage => ({
  id: `synthetic-${index}`,
  platform: "line",
  timestamp: Date.UTC(2026, 0, 1) + index * 60_000,
  senderId: "PERSON_A",
  senderName: "PERSON_A",
  content,
  type: "text",
});

const b64 = (text: string) => btoa(text);

const MATRIX: MatrixCase[] = [
  // S0-01 known credential forms
  { id: "kv-colon-space", expect: "blocked", messages: ["password: FakeFabricatedPw12345"] },
  { id: "kv-pw-abbrev", expect: "blocked", messages: ["PW: FakeFabricatedPw12345"] },
  { id: "kv-pin-digits", expect: "blocked", messages: ["PIN: 4821"] },
  { id: "env-compound-name", expect: "blocked", messages: ["OPENAI_API_KEY=FakeFabricatedValue0123456789"] },
  { id: "env-aws-secret", expect: "blocked", messages: ["aws_secret_access_key = FABRICATEDsecretValue0123456789"] },
  { id: "yaml-api-key", expect: "blocked", messages: ["api_key: FakeFabricatedApiKey12345"] },
  { id: "prefix-sk-generic", expect: "blocked", messages: ["sk-FABRICATEDabcdefghijklmnop123456"] },
  { id: "prefix-sk-ant", expect: "blocked", messages: ["sk-ant-api03-FABRICATEDabcdefghijklmnop123456"] },
  { id: "prefix-google-oauth", expect: "blocked", messages: ["ya29.FABRICATEDa0AfH6SMBxxxxxxxxxxxxxxxxxxx"] },
  { id: "prefix-npm", expect: "blocked", messages: ["npm_FABRICATEDabcdefghijklmnopqrstuvwxyz12"] },
  { id: "jwt", expect: "blocked", messages: ["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlIn0.FABRICATEDsignature123"] },
  { id: "cookie-header", expect: "blocked", messages: ["cookie: sessionid=FabSessionValue0987654321"] },
  // Japanese labels
  { id: "jp-ha", expect: "blocked", messages: ["パスワード は FakeFabricatedPw12345"] },
  { id: "jp-ga", expect: "blocked", messages: ["パスワードが FakeFabricatedPw12345 です"] },
  { id: "jp-kagikakko", expect: "blocked", messages: ["パスワード「FakeFabricatedPw12345」"] },
  { id: "jp-ninsho-bango", expect: "blocked", messages: ["認証番号 482913"] },
  // S0-02 URLs
  { id: "url-userinfo", expect: "blocked", messages: ["https://fakeuser:FakeFabricatedPw12345@example.test/path"] },
  { id: "url-db-dsn", expect: "blocked", messages: ["postgres://fakeuser:FakeFabricatedPw12345@db.example.test:5432/app"] },
  { id: "url-query-key", expect: "blocked", messages: ["https://example.test/api?key=FakeFabricatedApiKey12345"] },
  { id: "url-query-token", expect: "blocked", messages: ["https://example.test/cb?access_token=FakeAccessToken543210"] },
  { id: "url-signed-s3", expect: "blocked", messages: ["https://example.test/f?X-Amz-Signature=abcdef0123456789FAB"] },
  { id: "url-discord-webhook", expect: "blocked", messages: ["https://discord.com/api/webhooks/123456789012345678/FABRICATEDtokenvaluexxxxxxxxxxxx"] },
  // Unicode / zero-width / encodings
  { id: "zw-in-value", expect: "blocked", messages: ["password=Fabri​catedPw12345"] },
  { id: "fullwidth-value", expect: "blocked", messages: ["password=ＦａｂｒｉｃａｔｅｄＰｗ１２３４５"] },
  { id: "html-hex-entity", expect: "blocked", messages: ["password&#x3d;FakeFabricatedPw12345"] },
  { id: "base64-assignment", expect: "blocked", messages: [b64("password=FakeFabricatedPw12345")] },
  { id: "base64-jwt-header", expect: "blocked", messages: [b64("Authorization: Bearer FakeFabricatedBearer0987654321")] },
  // JSON / JSONL nesting and escaping
  { id: "json-nested", expect: "blocked", messages: ['{"auth":{"password":"FakeFabricatedPw12345"}}'] },
  { id: "json-escaped-quotes", expect: "blocked", messages: ['{\\"password\\":\\"FakeFabricatedPw12345\\"}'] },
  { id: "jsonl-two-records", expect: "blocked", messages: ['{"note":"hi"}\n{"refresh_token":"FakeFabricatedRefresh0123456"}'] },
  // Multiline and private-key bodies
  { id: "multiline-value", expect: "blocked", messages: ["password:\nFabricatedPw12345"] },
  { id: "pem-rsa", expect: "blocked", messages: ["-----BEGIN RSA PRIVATE KEY-----\nMIIFABRICATEDkeybody0000000000\n-----END RSA PRIVATE KEY-----"] },
  { id: "pem-openssh", expect: "blocked", messages: ["-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaFABRICATED0000000\n-----END OPENSSH PRIVATE KEY-----"] },
  { id: "pgp-private-block", expect: "blocked", messages: ["-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQFABRICATED00000000000\n-----END PGP PRIVATE KEY BLOCK-----"] },
  // Cross-message splits
  { id: "split-pem-across-messages", expect: "blocked", messages: ["-----BEGIN PRIVATE KEY-----", "MIIFABRICATEDkeybody0000000000", "-----END PRIVATE KEY-----"] },

  // Known gaps (NOT detected today). Human review of all four files remains mandatory.
  { id: "gap-jp-nonascii-value", expect: "known_gap", messages: ["パスワード：ふぁぶりけーと"] },
  { id: "en-pass-label", expect: "blocked", messages: ["wifi pass: FakeFabricatedPw12345"] },
  { id: "en-password-is", expect: "blocked", messages: ["my password is FakeZq9XYZ"] },
  { id: "en-password-space", expect: "blocked", messages: ["password fakehunter2"] },
  { id: "en-password-dash", expect: "blocked", messages: ["password - FakeZq9XYZ"] },
  { id: "en-pin-is", expect: "blocked", messages: ["PIN is 4821"] },
  { id: "en-code-is", expect: "blocked", messages: ["the code is 482913"] },
  { id: "en-otp-space", expect: "blocked", messages: ["otp 482913"] },
  { id: "gap-login-pair", expect: "known_gap", messages: ["login: fakeuser / fakepass"] },
  { id: "gap-quoted-with-space", expect: "known_gap", messages: ["password: 'Zq9 fake'"] },
  { id: "gap-split-label-then-value", expect: "known_gap", messages: ["パスワード教えるね", "FakeFabricatedPw12345"] },
  { id: "gap-opaque-unlabeled", expect: "known_gap", messages: ["これ使って FakeFabricatedOpaque9x8y7z6w5v"] },
  { id: "gap-payment-card", expect: "known_gap", messages: ["4111 1111 1111 1111"] },

  // Ordinary conversation that must stay exportable.
  { id: "fp-jp-change-howto", expect: "allowed", messages: ["パスワードの変更方法を教えて"] },
  { id: "fp-jp-forgot", expect: "allowed", messages: ["パスワード忘れた、また今度ね"] },
  { id: "fp-jp-code-missing", expect: "allowed", messages: ["認証コードが届かない"] },
  { id: "fp-en-prose", expect: "allowed", messages: ["password reset link expired, token of appreciation"] },
  { id: "fp-pin-word", expect: "allowed", messages: ["pin: tomorrow at noon"] },
  { id: "fp-short-code-query", expect: "allowed", messages: ["https://example.test/?code=1234"] },
  { id: "fp-plain-url", expect: "allowed", messages: ["https://www.example.test/news/2026/11/29/article"] },
  { id: "fp-clock-time", expect: "allowed", messages: ["時間: 12:30 了解"] },
  { id: "fp-en-password-weak", expect: "allowed", messages: ["my password is weak, I should change it"] },
  { id: "fp-en-code-ready", expect: "allowed", messages: ["the code is ready for review"] },
  { id: "fp-en-pass-exam", expect: "allowed", messages: ["I will pass the exam"] },
  { id: "fp-en-pin-word", expect: "allowed", messages: ["the pin is broken again"] },
];

function exportOutcome(messages: string[]): "blocked" | "exported" {
  try {
    buildChatGptExportPack(messages.map(msg), [], { dateMode: { mode: "relative_day" } });
    return "exported";
  } catch (error) {
    // Any fail-closed export refusal counts, but only constant error codes may surface.
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toMatch(/EXPORT_BLOCKED_[A-Z_]+/);
    for (const text of messages) {
      const fabricated = text.match(/Fabricated[A-Za-z0-9]+/)?.[0];
      if (fabricated) expect(String(error)).not.toContain(fabricated);
    }
    return "blocked";
  }
}

describe("S0 adversarial synthetic matrix (#50)", () => {
  it.each(MATRIX.filter(c => c.expect === "blocked"))("blocks $id", ({ messages }) => {
    expect(exportOutcome(messages)).toBe("blocked");
  });

  it.each(MATRIX.filter(c => c.expect === "allowed"))("does not block ordinary text $id", ({ messages }) => {
    expect(exportOutcome(messages)).toBe("exported");
  });

  it.each(MATRIX.filter(c => c.expect === "known_gap"))("documents unrecognized form $id", ({ messages }) => {
    // Update docs/privacy/secret-guard-coverage-matrix.md if this starts blocking.
    expect(exportOutcome(messages)).toBe("exported");
  });

  it("keeps every matrix id unique and documented", async () => {
    const ids = MATRIX.map(c => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const { readFileSync } = await import("node:fs");
    const doc = readFileSync("docs/privacy/secret-guard-coverage-matrix.md", "utf8");
    for (const id of ids) expect(doc).toContain(`\`${id}\``);
  });
});

describe("S0 remediation by local masking (#50)", () => {
  const value = "FakeFabricatedApiKey12345";

  it("exports once the full value is mapped and no file contains it", () => {
    const source = [msg(`api_key: ${value}`, 0)];
    const mappings: EntityMapping[] = [{ source: value, replacement: "[REDACTED_CREDENTIAL]", kind: "secret" }];
    const pack = buildChatGptExportPack(source, mappings, { dateMode: { mode: "relative_day" } });
    expect(pack.files).toHaveLength(4);
    for (const file of pack.files) {
      expect(file.content).not.toContain(value);
      expect(file.content).not.toContain(btoa(value));
    }
  });

  it("still blocks a partial mapping that leaves a recognizable remainder", () => {
    const source = [msg(`api_key: ${value}`, 0)];
    const mappings: EntityMapping[] = [{ source: "Fabricated", replacement: "[REDACTED]", kind: "secret" }];
    expect(() => buildChatGptExportPack(source, mappings, { dateMode: { mode: "relative_day" } }))
      .toThrow(SecretExportBlockedError);
  });
});
