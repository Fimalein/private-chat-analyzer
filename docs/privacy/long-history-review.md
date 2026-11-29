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

**Usability: open issue.** The viewer is a fixed 256 px (`h-64`) box. With a long excerpt, a person has to scroll hundreds of screens per file, and the "I reviewed the entire selected file" checkbox can be ticked without scrolling at all. Reviewing all messages of a long history is technically possible but not realistic. The default last-25 scope remains the practical path. Candidate improvements still need a product decision:

- show lines, characters and estimated screens per file, with a warning that suggests a narrower scope;
- a taller or full-screen review viewer;
- enable each file's checkbox only after its viewer has been scrolled to the end. This is a weak signal, not proof of reading.

None of these proves that a person actually read the files.
