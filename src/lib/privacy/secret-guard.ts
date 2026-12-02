/**
 * Defense-in-depth scanner for credential/secret *values*. This is not a
 * general PII detector or a guarantee of secret recognition.
 *
 * Audit source text as well as what is actually serialized. Never expose a
 * discovered value to console, telemetry, thrown errors, or CI artifacts.
 */
import type { ChatMessage } from "@/lib/chat-types";
import { isAppPlaceholder } from "@/lib/privacy/placeholders";

/** Larger inputs cannot be inspected and fail closed with ExportTooLargeError. */
export const MAX_SCAN_CHARS = 8_000_000;
const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/g;
const HTML_NUMERIC = /&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi;
const HTML_ENTITY = /&(amp|quot|apos|lt|gt);/gi;
const UNICODE_ESCAPE = /\\u([0-9a-f]{4})/gi;
const BASE64_RUN = /[A-Za-z0-9+/]{16,4096}={0,2}/g;
const MAX_BASE64_RUNS = 256;
// A value that is only a placeholder inserted by this app (PERSON_A, TERM_1,
// EMAIL_2, [REDACTED_CREDENTIAL]) is not a credential.
const VALUE_PLACEHOLDER = { test: isAppPlaceholder };

export type SecretAudit = { unmasked: number };

export class SecretExportBlockedError extends Error {
  constructor() {
    super("EXPORT_BLOCKED_SECRET");
    this.name = "SecretExportBlockedError";
    // No matched strings are exposed through the exception.
  }
}

/**
 * The selection is too large to inspect safely. Still a fail-closed block
 * (it extends SecretExportBlockedError), but the UI can tell the user to
 * narrow the scope instead of implying that a credential was found.
 */
export class ExportTooLargeError extends SecretExportBlockedError {
  constructor() {
    super();
    this.message = "EXPORT_BLOCKED_TOO_LARGE";
    this.name = "ExportTooLargeError";
  }
}

function base64Decodings(text: string): string[] {
  // Bounded: decode at most MAX_BASE64_RUNS printable UTF-8 runs. This catches
  // a pasted base64 credential *assignment*; it cannot recognize an opaque
  // base64 secret that has no recognizable label or prefix once decoded.
  const decoded: string[] = [];
  let runs = 0;
  for (const match of text.matchAll(BASE64_RUN)) {
    if (++runs > MAX_BASE64_RUNS) break;
    const run = match[0];
    if (run.length % 4 === 1) continue;
    try {
      const bytes = Uint8Array.from(atob(run.padEnd(Math.ceil(run.length / 4) * 4, "=")), c => c.charCodeAt(0));
      const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/.test(value)) decoded.push(value);
    } catch {
      // Not decodable as base64 UTF-8; the original form is still scanned.
    }
  }
  return decoded.length ? [decoded.join("\n")] : [];
}

function inspectionForms(value: string): string[] {
  if (value.length > MAX_SCAN_CHARS) throw new ExportTooLargeError();
  const found = new Set([value.normalize("NFKC").replace(ZERO_WIDTH, "")]);
  // Bounded decoding, NEVER a transformation of what the user sees/exports.
  for (let round = 0; round < 3; round++) {
    for (const text of [...found]) {
      const variants = [
        // JSON/JS string escaping that survives as literal text (e.g. a JSON
        // document pasted inside a message, then serialized again).
        text.replace(/\\(["'\\/])/g, "$1"),
        ...base64Decodings(text),
        text.replace(HTML_NUMERIC, (_, hex: string | undefined, decimal: string | undefined) => {
          const code = parseInt(hex || decimal || "0", hex ? 16 : 10);
          return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
            ? String.fromCodePoint(code) : "";
        }),
        text.replace(HTML_ENTITY, (_, name: string) =>
          ({ amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" })[name.toLowerCase() as "amp" | "quot" | "apos" | "lt" | "gt"]),
        text.replace(UNICODE_ESCAPE, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))),
      ];
      if (/%[0-9a-f]{2}/i.test(text)) {
        try { variants.push(decodeURIComponent(text)); }
        catch {
          variants.push(text.replace(/(?:%[0-9a-f]{2})+/gi, run => {
            try { return decodeURIComponent(run); } catch { return run; }
          }));
        }
      }
      for (const variant of variants) {
        if (variant.length > MAX_SCAN_CHARS) throw new ExportTooLargeError();
        found.add(variant.normalize("NFKC").replace(ZERO_WIDTH, ""));
      }
    }
  }
  return [...found];
}

function findValues(text: string): string[] {
  const values: string[] = [];
  function collect(regex: RegExp, group = 1) {
    for (const match of text.matchAll(regex)) {
      const value = match[group]?.trim();
      if (value && !VALUE_PLACEHOLDER.test(value)) values.push(value);
    }
  }

  // Generic assignment and JSON/YAML key-value styles, including tokens in
  // query strings. Only the VALUE is treated as a secret, so mapping a
  // credential value can preserve harmless surrounding conversation context.
  collect(/(?<![A-Za-z0-9])(?:[A-Za-z0-9]+[_-])*(?:password|passwd|pwd|pw|passphrase|passcode|api[_-]?key|apikey|client[_-]?secret|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|token|secret|otp|verification[_-]?code|one[_-]?time[_-]?code|session[_-]?id|session[_-]?token|sessionid|csrftoken|oauth[_-]?code|x-amz-signature|signature)(?:[_-][A-Za-z0-9]+)*(?![A-Za-z0-9])["']?\s*[:=]\s*["']?([^\s"'&,;\\#]{4,})/gi);

  // Numeric PINs are short, so require an explicit PIN label and digits only.
  collect(/(?<![A-Za-z0-9])(?:pin|pin[_-]?code)(?![A-Za-z0-9])\s*[:=]\s*["']?(\d{4,8})(?!\d)/gi);

  // Credential-bearing URL query parameters that are not caught by name above.
  collect(/[?&](?:key|api[_-]?key|sig|code|auth|jwt)=([^\s&#"'<>]{8,})/gi);

  // Common Japanese credential labels followed by an explicit ASCII-style
  // value (fabricated examples are regression-tested). This intentionally
  // avoids treating arbitrary Japanese prose as a secret value; users must
  // still inspect unrecognized or non-ASCII credentials manually.
  collect(/(?:パスワード|暗証番号|認証(?:コード|番号)|確認(?:コード|番号)|ワンタイム(?:パスワード|コード)|PINコード|パスコード|APIキー|シークレットキー)(?:[ \t]*(?:[:：=]|は|が)[ \t]*["'「『]?|[ \t]*[「『"']|[ \t]+)([A-Za-z0-9_@.\\/+=!?#$%-]{4,})/gi);

  // Natural English phrasing ("my password is X", "password for wifi is X",
  // "PIN 4821", "wifi pass: X"). Only credential-looking values count: a
  // digit, an inner capital, or a symbol other than - and '. Prose such as
  // "my password is weak", "the code is Ready" or "dress code is
  // smart-casual" stays allowed.
  const credentialLike = (value: string) =>
    /\d/.test(value) || /[a-z]/.test(value) && /.[A-Z]/.test(value) || /[^A-Za-z0-9'\-]/.test(value);
  const collectCredentialLike = (regex: RegExp) => {
    for (const match of text.matchAll(regex)) {
      const value = match[1]?.replace(/[.,!?;:)\]}>]+$/u, "");
      if (value && value.length >= 4 && credentialLike(value) && !VALUE_PLACEHOLDER.test(value)) values.push(value);
    }
  };
  const LINK = String.raw`(?:(?:\s+for\s+(?:\S+\s+){1,3}?|\s+)(?:is|was)\s*:?\s+|[ \t]*[-–:=][ \t]*`;
  collectCredentialLike(new RegExp(String.raw`(?<![A-Za-z0-9])(?:password|passwd|pwd|passcode|passphrase)(?![A-Za-z0-9])${LINK}|[ \t]+)["'“]?([^\s"'”]{4,})`, "gi"));
  // Everyday compounds such as "dress code" or "postal code" are not credentials.
  collectCredentialLike(new RegExp(String.raw`(?<![A-Za-z0-9?&])(?<!\b(?:dress|postal|zip|error|area|country|status|source|bar|qr|promo|color|colour)\s)(?:pass|pw|code|pin|otp|secret)(?![A-Za-z0-9])${LINK})["'“]?([^\s"'”]{4,})`, "gi"));
  collect(/(?<![A-Za-z0-9])(?:pin|otp)[ \t]+(\d{4,8})(?!\d)/gi);
  collect(/(?<![A-Za-z0-9])(?:verification|security|confirmation|login|auth(?:entication)?)[ \t]+code[ \t]+(\d{4,8})(?!\d)/gi);

  // Standalone API/authorization headers and credentials in natural language.
  collect(/\b(?:Bearer|Basic)\s+([a-z0-9._~+\/=-]{8,})\b/gi);
  collect(/(?:^|[\r\n])(?:Cookie|Set-Cookie|Authorization)\s*:\s*([^\r\n]+)/gim);
  collect(/\b(?:session_id|sessionid|connect\.sid|__Host-[A-Za-z-]+|__Secure-[A-Za-z-]+)\s*=\s*([^\s;,]{4,})/gi);

  // Typical opaque credentials and JWTs, with synthetic patterns in tests.
  collect(/\b(eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{8,})\b/g);
  collect(/\b((?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{28,}|xox[baprs]-[A-Za-z0-9-]{12,}|sk-[A-Za-z0-9_-]{20,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|ya29\.[A-Za-z0-9_-]{20,}|npm_[A-Za-z0-9]{30,}))\b/g);

  // Password embedded in URL userinfo (scheme://user:password@host).
  collect(/\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s@/]{4,})@/gi);

  // Webhook URLs whose path itself is the credential (認証付き共有URL).
  collect(/(https?:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9/_-]{16,})/gi);
  collect(/(https?:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{16,})/gi);

  // Check the payload too: replacing only the envelope marker is insufficient.
  const pemPayloads = /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY(?: BLOCK)?-----([\s\S]*?)(?:-----END (?:[A-Z ]+ )?PRIVATE KEY(?: BLOCK)?-----|$)/g;
  for (const block of text.matchAll(pemPayloads)) {
    for (const line of block[1].split(/\r?\n/)) {
      const payload = line.trim();
      if (/^[A-Za-z0-9+/=]{12,}$/.test(payload)) values.push(payload);
    }
  }

  // Even an incomplete pasted PEM key is blocked pending manual redaction.
  collect(/(-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY(?: BLOCK)?-----)/g);
  return values;
}

function messageTexts(messages: readonly ChatMessage[]): string[] {
  return messages.flatMap(m => [m.content, m.senderName, m.senderId]);
}

function secretValues(texts: readonly string[]): string[] {
  const secrets = new Set<string>();
  for (const text of texts) {
    for (const form of inspectionForms(text)) {
      for (const value of findValues(form)) secrets.add(value);
    }
  }
  return [...secrets];
}

/** Source-secrets not properly removed by local masking. No raw values escape. */
export function auditUnmaskedSecrets(
  raw: readonly ChatMessage[],
  prepared: readonly ChatMessage[],
): SecretAudit {
  const sourceValues = secretValues(messageTexts(raw));
  const preparedForms = messageTexts(prepared).flatMap(inspectionForms);
  const remaining = sourceValues.filter(value =>
    preparedForms.some(text => text.includes(value)),
  );
  const transformed = secretValues(messageTexts(prepared));
  return { unmasked: new Set([...remaining, ...transformed]).size };
}

/**
 * Re-inspect EVERY final serialized file, including JSON escaping / URL / HTML
 * forms. The raw values are only in transient memory, not the output or errors.
 */
export function assertNoExportedSecrets(
  raw: readonly ChatMessage[],
  prepared: readonly ChatMessage[],
  files: readonly { name: string; content: string }[],
): void {
  if (auditUnmaskedSecrets(raw, prepared).unmasked) {
    throw new SecretExportBlockedError();
  }
  const source = secretValues(messageTexts(raw));
  for (const file of files) {
    const forms = inspectionForms(file.name + "\n" + file.content);
    if (forms.some(text =>
      findValues(text).length > 0 ||
      source.some(value => text.includes(value))
    )) throw new SecretExportBlockedError();
  }
}
