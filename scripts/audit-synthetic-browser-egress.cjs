"use strict";

// Synthetic-only end-to-end check. Never run with real chat files.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const target = process.env.CHATSTORY_TEST_ORIGIN || "http://127.0.0.1:4173/private-chat-analyzer/";
const origin = new URL(target).origin;
const marker = "SYNTHETIC_CHAT_NETWORK_CANARY_20261106";
const syntheticChat = [
  "[LINE] Chat history with Alice",
  "Saved at 2026/10/11 20:00",
  "",
  "2026/10/11(日)",
  "9:10\tAlice\tSYNTHETIC_FIXTURE " + marker + " おはよう",
  "9:11\tBob\tSYNTHETIC_FIXTURE こんにちは",
  "9:12\tAlice\tSYNTHETIC_FIXTURE 解析テストです",
  "9:13\tBob\tSYNTHETIC_FIXTURE 架空タロウくんと架空高校に行った",
].join("\n");

(async () => {
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  let checkedRequests = 0;

  try {
    const context = await browser.newContext({
      serviceWorkers: "block",
      acceptDownloads: true,
    });
    const page = await context.newPage();

    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = request.url();
      const outbound = [url, request.postData() || "", JSON.stringify(request.headers())].join("\n");
      if (outbound.includes(marker)) failures.push("synthetic chat marker appeared in a network request");
      if (/^https?:/i.test(url)) {
        checkedRequests += 1;
        if (new URL(url).origin !== origin) {
          failures.push("unexpected off-origin HTTP request");
          return route.abort("blockedbyclient");
        }
      }
      return route.continue();
    });

    page.on("websocket", (socket) => {
      const u = socket.url();
      if (!/^wss?:/i.test(u) || new URL(u).host !== new URL(origin).host) {
        failures.push("unexpected WebSocket destination");
      }
      socket.on("framesent", (frame) => {
        if (String(frame.payload).includes(marker)) {
          failures.push("synthetic chat marker appeared in a WebSocket frame");
        }
      });
    });

    await page.goto(target, { waitUntil: "networkidle" });

    await page.locator('input[type="file"]').first().setInputFiles({
      name: "SYNTHETIC_FIXTURE-egress-audit.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(syntheticChat, "utf8"),
    });

    await page.getByRole("heading", { name: "読み込み内容を確認" }).waitFor();
    await page.getByRole("button", { name: "ダッシュボードを開く" }).click();
    await page.getByRole("button", { name: "メッセージ検索" }).waitFor();

    // Exercise privacy review, then verify the explicitly requested ZIP stays local.
    await page.getByRole("button", { name: /^プライバシー確認/ }).click();
    await page.getByRole("heading", { name: "プライバシー確認" }).waitFor();
    await page.getByRole("button", { name: "閉じる" }).last().click();

    // The reviewed export: acknowledge the recipient, preview and confirm all
    // four files, approve them, then save the approved ZIP locally.
    await page.getByRole("button", { name: /ChatGPT用に書き出す/ }).click();
    const saveZip = page.getByRole("button", { name: "承認済みZIPを保存（外部送信なし）" });
    assert.equal(await saveZip.isDisabled(), true, "ZIP save must be locked before review");
    await page.getByRole("checkbox", { name: /手動で共有すると選択した共有先にファイルの内容が渡ることを理解しました/ }).check();
    // Register a suggested nickname and a typed school name as mask words.
    await page.getByRole("button", { name: /^タロウ/ }).click();
    await page.getByLabel("Word to mask").fill("架空高校");
    await page.getByLabel("Mask word type").selectOption("school");
    await page.getByRole("button", { name: "追加", exact: true }).click();
    await page.getByRole("button", { name: "4ファイルの全文プレビューを作成" }).click();
    const viewer = page.getByRole("textbox", { name: "Full selected export file preview" });
    await viewer.waitFor();
    const txt = await viewer.inputValue();
    assert.ok(txt.includes("架空NAME_1くんとSCHOOL_1に行った"), "Registered mask words must be replaced in the preview");
    assert.ok(!txt.includes("タロウ") && !txt.includes("架空高校"), "Registered mask words must not remain");
    for (const name of ["chat_redacted.txt", "chat_redacted.jsonl", "analysis_index.json", "ChatGPT_analysis_instructions.txt"]) {
      await page.getByRole("button", { name, exact: true }).click();
      assert.ok((await viewer.inputValue()).length > 0, "Each preview must show file content");
      await page.getByRole("checkbox", { name: "このファイルの全文を確認しました" }).check();
      assert.equal(await saveZip.isDisabled(), true, "Per-file review alone must not unlock saving");
    }
    await page.getByRole("button", { name: "この4ファイルの内容を承認する" }).click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      saveZip.click(),
    ]);
    assert.equal(download.suggestedFilename(), "ChatStory_analysis_pack.zip");
    await page.getByRole("button", { name: "閉じる" }).last().click();

    await page.getByRole("button", { name: "メッセージ検索" }).click();
    await page.getByText(marker, { exact: false }).first().waitFor();
    await page.waitForLoadState("networkidle");

    assert.ok(checkedRequests > 0, "No page network requests were observed");
    assert.deepEqual(failures, [], "Unexpected data egress or third-party request detected");
    console.log("Synthetic browser egress audit passed (import, privacy review, reviewed four-file ZIP and explorer).");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  // Do not print file contents, network URLs, or request headers.
  console.error("Synthetic browser egress audit failed:", error.name || "Error");
  // Local debugging only (synthetic data); CI never sets this.
  if (process.env.AUDIT_DEBUG === "1") console.error(error.message);
  process.exitCode = 1;
});
