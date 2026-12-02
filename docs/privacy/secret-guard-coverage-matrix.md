# S0 secret guard — adversarial synthetic coverage matrix (#50)

Scope: `src/lib/privacy/secret-guard.ts`, exercised end-to-end through the standard four-file export (`buildChatGptExportPack`). Regression: [`tests/privacy/secret-guard-adversarial-matrix.test.ts`](../../tests/privacy/secret-guard-adversarial-matrix.test.ts). **All inputs are fabricated.** No real chats, credentials, or mappings may be added here.

> **Not a claim of exhaustive secret detection.** The guard is best-effort pattern recognition. A green export means only that none of the patterns below matched. Human review of all four files stays mandatory, and "not detected" never means "safe".

## How to read this

| Outcome | Meaning |
| --- | --- |
| **blocked** | Export refuses with a constant `EXPORT_BLOCKED_*` code. No matched value appears in the error. |
| **allowed** | Ordinary conversation that must stay exportable (false-positive check). |
| **known gap** | A credential-like input the guard does **not** recognize today. The test asserts it still exports, so this document cannot silently drift. If detection improves, move the case to *blocked* here and in the test. |

## Blocked (detected)

| Category (spec) | Case IDs |
| --- | --- |
| S0-01 key/value credentials | `kv-colon-space`, `kv-pw-abbrev`, `kv-pin-digits`, `env-compound-name`, `env-aws-secret`, `yaml-api-key`, `cookie-header` |
| S0-01 known token prefixes | `prefix-sk-generic`, `prefix-sk-ant`, `prefix-google-oauth`, `prefix-npm`, `jwt` |
| S0-01 Japanese labels | `jp-ha`, `jp-ga`, `jp-kagikakko`, `jp-ninsho-bango` |
| S0-01 English phrasing (credential-looking values only: a digit, mixed case or a symbol) | `en-pass-label`, `en-password-is`, `en-password-space`, `en-password-dash`, `en-pin-is`, `en-code-is`, `en-otp-space` |
| S0-02 URLs / authenticated share URLs | `url-userinfo`, `url-db-dsn`, `url-query-key`, `url-query-token`, `url-signed-s3`, `url-discord-webhook` |
| S0-02 Unicode / encodings | `zw-in-value`, `fullwidth-value`, `html-hex-entity`, `base64-assignment`, `base64-jwt-header` |
| S0-02 JSON / JSONL | `json-nested`, `json-escaped-quotes`, `jsonl-two-records` |
| S0-02 multiline / private keys | `multiline-value`, `pem-rsa`, `pem-openssh`, `pgp-private-block` |
| Cross-message split | `split-pem-across-messages` (each message is scanned; the PEM header alone blocks) |

Remediation: mapping the **full** value (for example to `[REDACTED_CREDENTIAL]`) lets the export proceed, and every one of the four files is rechecked. A partial mapping that leaves a recognizable remainder still blocks.

## Known gaps (not detected)

| Case ID | Why it is missed | Mitigation today |
| --- | --- | --- |
| `gap-jp-nonascii-value` | Japanese-label rule only accepts ASCII-like values, to avoid treating prose as a secret. | Manual review / mask. |
| `gap-login-pair` | `login: user / pass` has no credential label next to the value. | Manual review / mask. |
| `gap-quoted-with-space` | A quoted value with a space is cut at the space; here only 3 characters remain, below the 4-character minimum. | Manual review / mask. |
| `gap-split-label-then-value` | A label in one message and the value in the next are scanned separately. | Manual review / mask. |
| `gap-opaque-unlabeled` | A random-looking string with no label and no known prefix cannot be told apart from ordinary text. | Manual review / mask. |
| `gap-payment-card` | Payment card numbers are not in the S0 list in `masking-spec-v1.md`; no Luhn check exists. | Manual review; candidate for a separate PII rule. |

Other unsupported forms: credentials inside images, stickers or attachments (not imported, see the export's media limitation), arbitrary custom encodings (ROT13, hex dumps, compression), and secrets paraphrased in natural language.

## Allowed (false-positive checks)

`fp-jp-change-howto`, `fp-jp-forgot`, `fp-jp-code-missing`, `fp-en-prose`, `fp-pin-word`, `fp-short-code-query`, `fp-plain-url`, `fp-clock-time`, `fp-en-password-weak`, `fp-en-code-ready`, `fp-en-pass-exam`, `fp-en-pin-word`: ordinary talk about passwords, codes, PINs, URLs and times must still export.

## Known false positives (fail-closed)

These block although they may be harmless. The user must mask or reword the value before export:

- Japanese label plus ASCII word, for example `パスワードはiPhoneに保存してる`.
- Short generic key/value text such as `token: thanks`.
- Compound config-style keys, for example `secret_santa: Bobby`.
- English phrasing with a credential-looking value, for example `boarding pass: Gate12` or `the code is 2026`.

Incidental block: a message ending in `password=` followed by another message is currently blocked only because the serialized TXT puts the next record header after it. This is not a designed cross-message guarantee and must not be relied on.

## Bounds

- Decoding is bounded: 3 rounds of HTML/Unicode-escape/percent/JSON-backslash decoding, plus up to 256 printable-UTF-8 base64 runs (16–4096 chars) per text.
- Inputs above 8,000,000 characters fail closed.

## Update on 2026-11-29 (independent review)

An independent review found that English phrasing such as `my password is X`, `password X`, `PIN is 4821`, `the code is 482913`, `otp 482913` and `wifi pass: X` was not detected, unlike the Japanese equivalents. These now block when the value looks like a credential (it contains a digit, mixed case or a symbol). Label-only prose such as `my password is weak` still exports. `pass:` moved from known gaps to blocked.

## Update on 2026-12-02 (second independent review)

- A value that is only a placeholder inserted by this app (`PERSON_A`, `NAME_1`, `TERM_1`, `EMAIL_2`, `[REDACTED_CREDENTIAL]`) no longer counts as a credential. Before, masking a detected credential as a mask word, or a speaker alias after a label (`パスワードは PERSON_A…`), blocked export with no way to clear it.
- English phrasing now also covers `password is: X`, `password for wifi is X`, `pw is X`, `secret is X` and `verification code 482913`.
- A value now counts as credential-looking when it has a digit, a capital after the first character, or a symbol other than `-` and `'`. `the code is Ready`, `password Protected folder`, `dress code is smart-casual`, `postal code: 000-0000` and `error code: E-1234` no longer block.
- Still not detected: `pass X` without a separator, and credentials made only of lowercase letters after "is" (`my password is hunter`).

Regression: [`tests/export/review2-regressions.test.ts`](../../tests/export/review2-regressions.test.ts).
