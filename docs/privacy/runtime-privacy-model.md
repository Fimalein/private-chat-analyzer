# Runtime privacy model

This document describes what the application does with imported chat data at runtime. It is separate from the [public-repository privacy policy](public-repository-policy.md), which governs what may be committed to GitHub.

## Local import and analysis

Imported chat files are parsed and analyzed in the browser. The application is built as a static Next.js export and does not use an application API or database for chat contents.

Raw messages are kept in browser/React memory for the active session. The application does not intentionally send imported chat contents to an application backend during import, parsing, dashboard analysis, message exploration, privacy review, or export preparation.

This is an application-level statement, not a claim that a hosted webpage makes literally zero network requests. Hosting, browser features, extensions, linked resources, or other surrounding software may have their own network behavior.

## Privacy mappings

Privacy mappings are source-to-replacement rules such as a name to `PERSON_A` or an email address to `EMAIL_1`.

Mappings are session-local. The application does not include the source-to-replacement mapping table in a ChatGPT export pack.

Pseudonymization is only as complete as the mappings and detectors applied. A name, place, rare event, date, or other contextual clue can remain identifying even when structured identifiers have been replaced.

## Structured PII scan

Privacy Review scans browser-local message data for supported structured patterns, including credentials/tokens, email addresses, phone numbers, URLs, IPv4 addresses, postal codes, and long numeric identifiers.

The scanner is a review aid, not an anonymity proof. It can have false positives and false negatives, and it does not attempt to understand every free-form name, place, relationship, event, or contextual clue.

## Privacy Review actions

Privacy Review offers three actions:

- **Pseudonymize**: adds a replacement mapping and keeps a typed placeholder such as `EMAIL_1`.
- **Redact**: adds a replacement mapping that removes the detected value behind a redaction placeholder.
- **Keep / ignore**: marks the candidate as reviewed but does **not** remove or replace the underlying value.

`Keep / ignore` is therefore not an export approval. A high-risk value that is ignored in Privacy Review can still block export because the exporter independently scans the transformed output immediately before generation.

The review counter describes review state. It must not be interpreted as a guarantee that the resulting transcript is anonymous.

## ChatGPT export pack

The export path applies the current privacy mappings, then rescans the transformed messages for supported structured PII.

The user-facing flow (as of 2026-11-30):

1. **Scope.** Only the selected messages are scanned and serialized: the last 25 by default, or the last 100/500/2000, an inclusive local date range, or explicitly all. A selection too large to inspect (a message or serialized file above 8,000,000 characters) is blocked.
2. **Mask words.** The user can register nicknames, names, places, schools or companies. They are stored as session-local mappings and exported as `NAME_n`, `PLACE_n`, `SCHOOL_n`, `ORG_n` or `TERM_n`. Kana and letter-case variants are registered together. Export stops if a registered word survives in another spelling. Suggestions (words before さん/くん and similar) are hints; nothing is masked until the user adds it. The registered list is not exported. By default it is saved in this browser's localStorage under a SHA-256 hash of the participant names and restored for a chat with the same people (other mappings, Privacy Review decisions and messages are not saved). Anyone who can use the browser profile can read the saved words. Turning "save on this device" off deletes them. Without Web Crypto (for example plain-HTTP LAN testing) nothing is saved.
3. **Speakers.** Sender labels become role-neutral `PERSON_A` / `PERSON_B`. Participant display names of two or more characters that appear in message text are replaced with the same label, including the name of a participant who has no message in the selected scope. Text inside an existing placeholder is never rewritten. Short names (two kana, or up to three Latin letters) are replaced only when they stand alone or carry an honorific, because they collide with ordinary words (あや in あやまる, Al in Also); the dialog counts messages where a name or part of one remains. Nicknames are not detected automatically; register them as mask words.
4. **Credentials.** Recognized credentials block export and cannot be overridden ([coverage and known gaps](secret-guard-coverage-matrix.md)).
5. **Review and approval.** The user acknowledges the intended recipient, previews the four exact files (a full-screen view is available), confirms each one and approves the set. Any change to the source, mappings (including mask words), scope, date mode, recipient or observer variant invalidates the preview. At save or share time the pack is rebuilt, rescanned and compared byte for byte with the reviewed files.
6. **Dates.** The dialog defaults to relative days (`DAY_0001`); exact timestamps or a whole-week shift must be chosen explicitly.

A confirmation checkbox is not proof that a person read a file, and none of these steps makes a transcript anonymous.

- Remaining **high-risk** structured findings block export.
- Remaining **medium-risk** findings are shown as warnings and do not block export.
- The source mapping table is not serialized.
- Internal sender IDs and source-line metadata are not serialized in the JSONL export.
- Export-safe sequential message IDs are generated instead of exposing original internal message IDs.
- The source filename is not included in the generated pack.

The generated pack contains:

- `chat_redacted.txt` — a human-readable transcript with quoted body lines;
- `chat_redacted.jsonl` — the canonical top-level message records for citations, speaker attribution and content;
- `analysis_index.json` — navigation/derived metadata, not a substitute for the transcript;
- `ChatGPT_analysis_instructions.txt` — instructions describing how the pack should be interpreted.

A header-like string or nested JSON inside message content is quoted dialogue, not a separate record. Credential scans cover recognized forms, with bounded decoding and normalization; secrets split across messages, arbitrary encodings and unrecognized values may escape detection. Review the complete selected excerpt and all four files.

Generation happens in the browser. Files leave the application only after the user explicitly invokes sharing/download; the browser may then hand them to the operating system or a selected share target.

## Date privacy modes

Export date handling is explicit and optional. The application does not silently alter dates.

- **Exact** keeps the original timestamps.
- **Shift by whole weeks** moves every timestamp by the same user-selected offset, preserving ordering, weekday, and intervals. The chosen mode is recorded, but the numeric shift offset is intentionally not written into the export pack.
- **Relative day + clock** replaces calendar dates with labels such as `DAY_0001` while preserving chronology and elapsed durations; raw epoch timestamps are omitted from that representation.

Date anonymization reduces one source of temporal identifiability but does not remove contextual clues inside message text.

## What the application cannot guarantee

A successful scan or export does not mean that a conversation is fully anonymous. Manual review may still be required for names, locations, dates mentioned in message content, uncommon events, organizations, schools, medical context, relationship details, screenshots, or combinations of otherwise harmless facts.

In short: **no structured high-risk finding detected does not mean completely anonymized**.
