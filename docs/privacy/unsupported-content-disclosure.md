# How unsupported content appears in the export (#50)

The export contains only what the importer turns into text. Nothing below is scanned as media, and **a placeholder is never evidence that the underlying content was safe or sanitized**. It only shows that a message existed. Regression: [`tests/parse/unimported-content.test.ts`](../../tests/parse/unimported-content.test.ts) (fabricated data only).

| Content | LINE (TXT) | Telegram (JSON) | Meta (JSON) |
| --- | --- | --- | --- |
| Text | exported | exported | exported |
| Photo / video | type `image` / `video`, empty content | type `image` / `video`, empty content; caption kept as a separate `text` message | type `image` / `video`, empty content; text kept as a separate `text` message |
| Sticker / GIF | type `sticker` | type `sticker` | type `sticker` (`sticker`, `gifs`, shared `.gif` link) |
| Voice / audio | LINE's own placeholder text, exported as `text` | file-less voice/audio → `[Attachment: not imported]` (`system`); with a file → `File` (`system`) | **labeled `video`** (inherited ChatStory behavior; label is approximate) |
| Generic file | LINE's own placeholder text, exported as `text` | `File` (`system`) | `[File attachment: not imported]` (`system`). File names and paths are not exported. |
| Contact card | LINE's own placeholder text, exported as `text` | `[Contact card: details not imported]` (`system`) | not handled by this importer (no placeholder) |
| Location | LINE's own placeholder text, exported as `text` | `[Location: details not imported]` (`system`) | not handled by this importer (no placeholder) |
| Poll | LINE's own placeholder text, exported as `text` | `[Poll: details not imported]` (`system`) | not handled by this importer (no placeholder) |
| Shared link | the URL as written in the message | link text from the message | the user's text **plus** the shared link; attachment notices are replaced by the link. Link previews (`share_text`, owner) are not exported. |
| Calls | type `call` with duration when present | type `call` with duration | type `call` with duration |
| Reactions, edits, forwards, reply targets | not exported | not exported | not exported |

**LINE caveat:** LINE writes its own placeholder text into the TXT export, and the app exports that text as-is. If LINE's text for a location, contact or file includes details, those details are exported and must be reviewed like any other text. This has not been verified against every LINE version or language.

The TXT header, the analysis instructions and `analysis_index.json` (`contentLimitations.unimportedDetailsShownAsPlaceholders`, `messageTypeLabelsApproximate`) tell the recipient model that placeholders mark messages without imported details and that type labels are approximate. The review dialog shows the same caveat in Japanese, English and Traditional Chinese.

## Changes on 2026-11-29

- Meta: text written next to a shared link was replaced by the link. It is now kept.
- Meta: messages containing only `files` were dropped silently. They now appear as `[File attachment: not imported]`. `gifs` are now stickers.
- Telegram: contact, location, poll and file-less media messages were dropped silently. They now appear as placeholders without their details. Fully empty messages are still dropped.
