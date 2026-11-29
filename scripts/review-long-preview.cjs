"use strict";

/**
 * SYNTHETIC_FIXTURE ONLY. Local helper for the #50 manual long-history review.
 *
 * Imports a fabricated long LINE export (see generate-synthetic-long-chat.mjs)
 * into the statically built app, previews ALL messages in the standard
 * four-file review, and checks that each preview shows the complete file
 * rather than a truncated excerpt. It writes a JSON report and screenshots
 * (desktop + phone-sized Chromium) for a human reviewer. It never shares,
 * downloads or uploads anything, and aborts every off-origin request.
 *
 * Usage (after `npm run build` and serving ./out on CHATSTORY_TEST_ORIGIN):
 *   node scripts/review-long-preview.cjs <synthetic-fixture.txt> [report-dir]
 *
 * Phone-sized Chromium is NOT a real Android device (#51).
 */
const assert = require("node:assert/strict");
const { mkdir, readFile, writeFile } = require("node:fs/promises");
const { basename, join } = require("node:path");
const { chromium } = require("playwright");

const origin = process.env.CHATSTORY_TEST_ORIGIN || "http://127.0.0.1:4173";
const [fixturePath, reportDir = "benchmark-output/long-review"] = process.argv.slice(2);
if (!fixturePath || !basename(fixturePath).startsWith("SYNTHETIC_FIXTURE")) {
  console.error("Pass a generated SYNTHETIC_FIXTURE*.txt file. Never use a real chat export.");
  process.exit(1);
}

const MARKERS = {
  first: "SYNTHETIC_LONG_REVIEW_FIRST_MESSAGE",
  last: "SYNTHETIC_LONG_REVIEW_LAST_MESSAGE",
  longLineTail: "SYNTHETIC_LONG_LINE_TAIL",
  multilineTail: "SYNTHETIC_MULTILINE_TAIL_",
  checkpoint: "SYNTHETIC_CHECKPOINT_",
};
const FILES = [
  "chat_redacted.txt",
  "chat_redacted.jsonl",
  "analysis_index.json",
  "ChatGPT_analysis_instructions.txt",
];
const count = (text, needle) => text.split(needle).length - 1;

async function reviewIn(browser, label, contextOptions, source) {
  const context = await browser.newContext({ ...contextOptions, serviceWorkers: "block", acceptDownloads: false });
  await context.addInitScript(() => window.localStorage.setItem("chatstory-locale", "en"));
  let offOrigin = 0;
  await context.route("**/*", route => {
    const url = route.request().url();
    if ((url.startsWith("http:") || url.startsWith("https:")) && new URL(url).origin !== new URL(origin).origin) {
      offOrigin++;
      return route.abort("blockedbyclient");
    }
    return route.continue();
  });
  const page = await context.newPage();
  await page.goto(origin, { waitUntil: "networkidle" });
  await page.locator('input[type="file"]').first().setInputFiles({
    name: basename(fixturePath), mimeType: "text/plain", buffer: source,
  });
  await page.getByRole("heading", { name: /Check this chat/ }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: /Open dashboard/ }).click();
  await page.getByRole("button", { name: /Export for ChatGPT/ }).click();
  await page.getByLabel("Export message scope").selectOption("all");
  const detailHint = await page.getByLabel("Location and contact review hint").innerText().catch(() => "");

  const started = Date.now();
  await page.getByRole("button", { name: /Generate local preview of 4 exact files/ }).click();
  const viewer = page.getByRole("textbox", { name: "Full selected export file preview" });
  await viewer.waitFor({ timeout: 120_000 });
  const previewMs = Date.now() - started;

  const files = [];
  for (const name of FILES) {
    await page.getByRole("button", { name, exact: true }).click();
    const content = await viewer.inputValue();
    const box = await viewer.evaluate(el => ({
      clientHeight: el.clientHeight, scrollHeight: el.scrollHeight, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth,
    }));
    await viewer.scrollIntoViewIfNeeded();
    const shotBase = join(reportDir, `${label}-${name.replace(/\W+/g, "_")}`);
    await viewer.screenshot({ path: `${shotBase}-top.png` });
    await viewer.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await viewer.screenshot({ path: `${shotBase}-bottom.png` });
    const sizeLabel = await page.getByLabel("Selected file size").innerText();
    const longWarning = await page.getByRole("note").filter({ hasText: /This file is long/ }).count() > 0;
    let fullScreen;
    if (name === "chat_redacted.txt") {
      await page.getByRole("button", { name: "Full-screen review" }).click();
      const full = await viewer.evaluate(el => ({
        clientHeight: el.clientHeight, scrollHeight: el.scrollHeight, viewport: window.innerHeight,
        overlayHeight: el.closest('[role="dialog"][aria-modal="true"]')?.getBoundingClientRect().height ?? 0,
      }));
      await page.screenshot({ path: join(reportDir, `${label}-fullscreen.png`) });
      await viewer.press("Escape");
      const exited = await page.getByRole("button", { name: "Full-screen review" }).count() === 1;
      fullScreen = {
        viewerShareOfViewport: Number((full.clientHeight / full.viewport).toFixed(2)),
        viewerScreensToRead: Math.ceil(full.scrollHeight / Math.max(1, full.clientHeight)),
        escapeExits: exited,
        coversViewport: Math.round(full.overlayHeight) === full.viewport,
      };
    }
    files.push({
      name,
      sizeLabel,
      longWarning,
      fullScreen,
      characters: content.length,
      lines: content.split("\n").length - (content.endsWith("\n") ? 1 : 0),
      viewerScreensToRead: Math.ceil(box.scrollHeight / Math.max(1, box.clientHeight)),
      horizontalScrollInViewer: box.scrollWidth > box.clientWidth,
      markers: name.startsWith("chat_redacted") ? {
        first: content.includes(MARKERS.first),
        last: content.includes(MARKERS.last),
        longLineTail: content.includes(MARKERS.longLineTail),
        multilineTails: count(content, MARKERS.multilineTail),
        checkpoints: count(content, MARKERS.checkpoint),
      } : undefined,
    });
  }
  const pageOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > window.innerWidth);
  await page.screenshot({ path: join(reportDir, `${label}-review-panel.png`) });
  await context.close();
  return { label, detailHint, previewMs, pageHorizontalOverflow: pageOverflow, offOriginRequests: offOrigin, files };
}

(async () => {
  await mkdir(reportDir, { recursive: true });
  const source = await readFile(fixturePath);
  const text = source.toString("utf8");
  const expected = {
    multilineTails: count(text, MARKERS.multilineTail),
    checkpoints: count(text, MARKERS.checkpoint),
    locationLike: count(text, "\t[位置情報]"),
    contactLike: count(text, "\t[連絡先]"),
  };
  const browser = await chromium.launch({ headless: true });
  try {
    const results = [
      await reviewIn(browser, "desktop", { viewport: { width: 1280, height: 900 } }, source),
      await reviewIn(browser, "phone", { viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true }, source),
    ];
    const report = { fixture: basename(fixturePath), expected, results };
    await writeFile(join(reportDir, "report.json"), JSON.stringify(report, null, 2));
    for (const result of results) {
      assert.equal(result.offOriginRequests, 0, `${result.label}: off-origin request attempted`);
      if (expected.locationLike + expected.contactLike > 0) {
        assert.match(result.detailHint, new RegExp(`${expected.locationLike} location-like and ${expected.contactLike} contact-like`),
          `${result.label}: location/contact review hint missing or wrong`);
      }
      for (const file of result.files) {
        assert.ok(file.characters > 0, `${result.label}/${file.name}: empty preview`);
        assert.match(file.sizeLabel, new RegExp(`^${file.lines.toLocaleString()} lines · `),
          `${result.label}/${file.name}: size label missing or wrong`);
        if (file.fullScreen) {
          assert.ok(file.fullScreen.escapeExits, `${result.label}: Escape must leave full-screen review`);
          assert.ok(file.fullScreen.coversViewport, `${result.label}: full-screen review must cover the viewport`);
          assert.ok(file.fullScreen.viewerShareOfViewport >= 0.5, `${result.label}: full-screen viewer too small`);
        }
        if (!file.markers) continue;
        assert.ok(file.longWarning, `${result.label}/${file.name}: long-file warning missing`);
        assert.ok(file.markers.first && file.markers.last, `${result.label}/${file.name}: first/last message missing`);
        assert.ok(file.markers.longLineTail, `${result.label}/${file.name}: long line truncated`);
        assert.equal(file.markers.multilineTails, expected.multilineTails, `${result.label}/${file.name}: multiline messages missing`);
        assert.equal(file.markers.checkpoints, expected.checkpoints, `${result.label}/${file.name}: checkpoints missing`);
      }
    }
    console.log(`Complete-preview checks passed. Report and screenshots: ${reportDir}`);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error("Long preview review FAILED:", error.message);
  process.exitCode = 1;
});
