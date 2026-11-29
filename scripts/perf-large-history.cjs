"use strict";

/**
 * SYNTHETIC_FIXTURE ONLY. Local large-history performance probe (#50).
 *
 * Imports fabricated LINE exports of increasing size into the statically
 * built app (desktop-size Chromium), then measures import time, export-dialog
 * interaction latency with the default last-25 scope, "all" preview
 * generation time, interaction latency while a large preview is open, long
 * tasks and JS heap. Aborts every off-origin request. Never shares/downloads.
 *
 * Usage (after `npm run build`, serving ./out on CHATSTORY_TEST_ORIGIN):
 *   node scripts/perf-large-history.cjs <SYNTHETIC_FIXTURE*.txt>... [--out report.json]
 */
const { writeFile } = require("node:fs/promises");
const { readFileSync } = require("node:fs");
const { basename } = require("node:path");
const { chromium } = require("playwright");

const origin = process.env.CHATSTORY_TEST_ORIGIN || "http://127.0.0.1:4173";
const args = process.argv.slice(2);
const outIndex = args.indexOf("--out");
const reportPath = outIndex >= 0 ? args[outIndex + 1] : "benchmark-output/perf-large-history.json";
const fixtures = args.filter((_, index) => outIndex < 0 || (index !== outIndex && index !== outIndex + 1));
if (fixtures.length === 0 || fixtures.some(file => !basename(file).startsWith("SYNTHETIC_FIXTURE"))) {
  console.error("Pass generated SYNTHETIC_FIXTURE*.txt files only. Never use a real chat export.");
  process.exit(1);
}

async function heapMb(page) {
  const client = await page.context().newCDPSession(page);
  await client.send("HeapProfiler.collectGarbage");
  const { usedSize } = await client.send("Runtime.getHeapUsage");
  await client.detach();
  return Math.round(usedSize / 1024 / 1024);
}

/** Click and wait for the next painted frame; returns elapsed ms. */
async function clickLatency(page, locator) {
  const handle = await locator.elementHandle();
  return page.evaluate(el => new Promise(resolve => {
    const start = performance.now();
    el.click();
    setTimeout(() => resolve(Math.round(performance.now() - start)), 0);
  }), handle);
}

async function measure(browser, fixturePath) {
  const step = name => process.env.PERF_DEBUG && console.error("step", name);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  await context.addInitScript(() => {
    window.localStorage.setItem("chatstory-locale", "en");
    window.__longTasks = [];
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) window.__longTasks.push(Math.round(entry.duration));
    }).observe({ type: "longtask", buffered: true });
  });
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
  const source = readFileSync(fixturePath);
  const result = { fixture: basename(fixturePath), bytes: source.length };
  step("heapBeforeImportMb");
  result.heapBeforeImportMb = await heapMb(page);

  let started = Date.now();
  await page.locator('input[type="file"]').first().setInputFiles({ name: basename(fixturePath), mimeType: "text/plain", buffer: source });
  await page.getByRole("heading", { name: /Check this chat/ }).waitFor({ timeout: 300_000 });
  await page.getByRole("button", { name: /Open dashboard/ }).click();
  await page.getByRole("button", { name: /Export for ChatGPT/ }).waitFor({ timeout: 300_000 });
  step("importToDashboardMs");
  result.importToDashboardMs = Date.now() - started;
  result.heapDashboardMb = await heapMb(page);

  started = Date.now();
  await page.getByRole("button", { name: /Export for ChatGPT/ }).click();
  await page.getByLabel("Export message scope").waitFor();
  step("openDialogMs");
  result.openDialogMs = Date.now() - started;

  const ack = page.getByRole("checkbox", { name: /I understand that downloading/ });
  step("recent25ToggleMs");
  result.recent25ToggleMs = [await clickLatency(page, ack), await clickLatency(page, ack)];

  await page.getByLabel("Export message scope").selectOption("all");
  started = Date.now();
  await page.getByRole("button", { name: /Generate local preview of 4 exact files/ }).click();
  const viewer = page.getByRole("textbox", { name: "Full selected export file preview" });
  const tooLarge = page.getByRole("alert").filter({ hasText: /too large to inspect safely/ });
  await viewer.or(tooLarge).first().waitFor({ timeout: 300_000 });
  step("allPreviewMs");
  result.allPreviewMs = Date.now() - started;
  result.allPreviewOutcome = await tooLarge.count() > 0 ? "blocked_too_large" : "preview";
  if (result.allPreviewOutcome !== "preview") {
    result.offOriginRequests = offOrigin;
    await context.close();
    return result;
  }
  result.heapWithAllPreviewMb = await heapMb(page);

  const fileTab = page.getByRole("button", { name: "chat_redacted.jsonl", exact: true });
  step("allPreviewTabSwitchMs");
  result.allPreviewTabSwitchMs = await clickLatency(page, fileTab);
  const reviewed = page.getByRole("checkbox", { name: /I reviewed the entire selected file/ });
  result.allPreviewCheckboxMs = [await clickLatency(page, reviewed), await clickLatency(page, reviewed)];
  step("longTasks");
  result.longTasks = await page.evaluate(() => ({
    count: window.__longTasks.length,
    maxMs: Math.max(0, ...window.__longTasks),
    totalMs: window.__longTasks.reduce((a, b) => a + b, 0),
  }));
  result.offOriginRequests = offOrigin;
  await context.close();
  return result;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    for (const fixture of fixtures) {
      const result = await measure(browser, fixture);
      results.push(result);
      console.log(JSON.stringify(result));
    }
  } finally {
    await browser.close();
  }
  await writeFile(reportPath, JSON.stringify({ origin, results }, null, 2));
  if (results.some(r => r.offOriginRequests > 0)) {
    console.error("Off-origin request attempted");
    process.exitCode = 1;
  }
})().catch(error => {
  console.error("Large-history probe FAILED:", error.message);
  process.exitCode = 1;
});
