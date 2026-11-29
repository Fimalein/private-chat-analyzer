# Long-history four-file review check (#50)

This is a local procedure for the #50 P0 item "usable, complete local inspection". It uses **fabricated data only**. Never run it on a real chat export, and never commit the generated fixture, report or screenshots (`benchmark-output/` is git-ignored).

## Steps

```bash
npm run build
python3 -m http.server 4173 --bind 127.0.0.1 --directory out &
node scripts/generate-synthetic-long-chat.mjs --messages 2000
node scripts/review-long-preview.cjs benchmark-output/SYNTHETIC_FIXTURE-long-review.txt
```

The generator writes a deterministic LINE-style export containing:

- two fabricated speakers across about one month;
- Japanese, English, Chinese and Korean text, emoji including ZWJ sequences, combining characters, full-width characters and example.test URLs;
- sticker, photo, video and call placeholders;
- 20 multiline quoted messages with tabs and quotes;
- one line of about 16,000 characters;
- first-message, last-message and checkpoint markers every 100 messages.

The review script runs the static app in Chromium at desktop size (1280×900) and phone size (393×851, touch). It selects **all messages**, generates the four-file preview and, for every file:

- reads the exact preview text;
- checks that the TXT and JSONL previews contain the first and last messages, the end of the long line, every multiline message and every checkpoint;
- saves screenshots of the top and bottom of the viewer;
- records size, the number of viewer screens needed to read the file, and any horizontal overflow;
- aborts any off-origin request.

The phone-sized run is Chromium emulation, **not** a real Android device (#51).

## Result on 2026-11-29 (2,000 fabricated messages)

| | Desktop | Phone-sized |
| --- | --- | --- |
| Preview generation | 757 ms | 639 ms |
| TXT / JSONL complete (all markers present) | yes / yes | yes / yes |
| Page horizontal overflow | no | no |
| Off-origin requests | 0 | 0 |
| Viewer screens to read TXT (159,292 chars) | 511 | 719 |
| Viewer screens to read JSONL (371,307 chars) | 754 | 928 |

**Completeness: passed.** The previews show the whole file, not a truncated excerpt.

**Usability: first finding.** The viewer was a fixed 256 px (`h-64`) box. With a long excerpt, a person had to scroll hundreds of screens per file, and the "I reviewed the entire selected file" checkbox can be ticked without scrolling at all.

## Follow-up on 2026-11-29: size warning and full-screen review

The standard review now shows, for the selected file:

- its size in lines and Unicode characters (`src/lib/export/review-effort.ts`);
- a warning suggesting a narrower scope when the file has more than 500 lines or 40,000 characters. The default last-25 excerpt stays below this;
- a **Full-screen review** toggle. The file tabs, viewer, size, warning and per-file checkbox fill the viewport, and Escape or "Exit full screen" returns to the dialog. Any scope, source, mapping, date or recipient change still invalidates the preview, and leaves full screen.

The review script now also checks the size label, the warning on long TXT/JSONL previews, that full screen covers the whole viewport and that Escape exits it.

| Viewer screens to read TXT (2,000 messages) | Desktop | Phone-sized |
| --- | --- | --- |
| Dialog viewer (256 px) | 511 | 719 |
| Full-screen viewer | 195 | 259 |

Full screen makes review easier, but a long history is still a lot to read, so the warning points users to a narrower scope. Still open: enabling each file's checkbox only after scrolling to the end, which is a weak signal and not proof of reading. Nothing here proves that a person actually read the files.

## Large-history performance probe on 2026-11-29

`scripts/perf-large-history.cjs` imports fabricated LINE exports of 2,000 to 100,000 messages into the static build (desktop-size headless Chromium on a CI-class Linux container) and records timing, interaction latency and JS heap. Generate inputs with `node scripts/generate-synthetic-long-chat.mjs --messages N --out benchmark-output/SYNTHETIC_FIXTURE-perf-N.txt`.

Findings and fixes:

- The approval snapshot and context ID serialize the whole imported transcript with `JSON.stringify`, and both were rebuilt on every render. They are now memoized on their inputs. The exact-string comparison and the byte-exact handoff check are unchanged. Default-scope checkbox latency at 10,000 messages dropped from 35–43 ms to 1–2 ms.
- An "all" selection of 50,000 synthetic messages produces a JSONL file above the 8,000,000-character inspection limit. The guard correctly failed closed, but with the same error as a found credential, and the dialog only said "Export failed". It now throws `ExportTooLargeError`, which still blocks, and the dialog asks the user to narrow the scope.

| Messages | Import → dashboard | Heap at dashboard | Default-scope click | "All" preview |
| --- | --- | --- | --- | --- |
| 2,000 | 0.19 s | 7 MB | 1 ms | 0.8 s |
| 10,000 | 0.36 s | 19 MB | 1–2 ms | 2.4 s (heap 35 MB) |
| 50,000 | 1.2 s | 60 MB | 2–4 ms | blocked as too large after 6.6 s |
| 100,000 | 2.0 s | 115 MB | 2 ms | blocked as too large after 14.5 s |

Still open: an oversized "all" selection keeps the main thread busy for several seconds before the too-large message appears. A size estimate could reject it earlier. Phone hardware is slower than this container, and results on a real Android device are not measured (#51).
