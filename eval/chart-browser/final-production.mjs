import { createRequire } from "node:module";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const fixturePath = path.join(root, "tests/fixtures/real-world-sales.csv");
const expected = JSON.parse(fs.readFileSync(path.join(root, "tests/fixtures/real-world-sales.expected.json"), "utf8"));
const BASE = "http://127.0.0.1:5206";
const server = await createServer({
  root,
  optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
  server: { host: "127.0.0.1", port: 5206, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
const apiRequests = [];
const externalHosts = new Set();
page.on("pageerror", (e) => pageErrors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") pageErrors.push(m.text().slice(0, 250));
});
await page.addInitScript(() => {
  const voices = [
    { name: "English US", lang: "en-US", voiceURI: "English US", localService: true, default: true },
    { name: "Hindi India", lang: "hi-IN", voiceURI: "Hindi India", localService: true, default: false },
  ];
  const listeners = new Set();
  const synth = {
    getVoices: () => voices,
    speak: () => {},
    cancel: () => {},
    pause: () => {},
    resume: () => {},
    addEventListener: (event, cb) => {
      if (event === "voiceschanged") listeners.add(cb);
    },
    removeEventListener: (event, cb) => {
      if (event === "voiceschanged") listeners.delete(cb);
    },
  };
  class MockUtterance {
    constructor(text) {
      this.text = text;
    }
  }
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synth });
  Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: MockUtterance });
});
await context.route("**/*", (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.pathname.startsWith("/api/")) {
    apiRequests.push({ path: url.pathname, body: req.postData() ?? "" });
    return route.fulfill({ status: 500, json: { error: "live provider calls are disabled in this test" } });
  }
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
  externalHosts.add(url.hostname);
  if (url.hostname === "cdn.jsdelivr.net" && req.method() === "GET") return route.continue();
  return route.abort();
});
page.setDefaultTimeout(20000);

async function waitAskReady() {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[placeholder^="Ask a question"]');
    return Boolean(input) && !input.disabled && !document.body.innerText.includes("Loading table into DuckDB");
  });
}

async function askLocal(question, check) {
  await waitAskReady();
  const before = await page.locator(".turn-enter").count();
  await page.locator('input[placeholder^="Ask a question"]').fill(question);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction((n) => document.querySelectorAll(".turn-enter").length > n, before, { timeout: 10000 });
  const last = page.locator(".turn-enter").first();
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".turn-enter");
      if (!el || el.querySelector(".thinking-dot")) return false;
      const text = el.innerText;
      return /local/i.test(text) && !/thinking/i.test(text);
    },
    null,
    { timeout: 60000 }
  );
  if (check) await check(last);
  await page.waitForTimeout(250);
  return last;
}

async function pinHeader(options = {}) {
  await page.locator(".turn-enter").first().locator('button[title="Pin to Dashboard"]').click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor({ timeout: 10000 });
  if (options.newDashboard) {
    const dest = dialog.locator("[data-pin-destination]");
    if ((await dest.inputValue()) !== "__new") await dest.selectOption("__new");
    await dialog.locator("input").first().fill(options.newDashboard);
  }
  await dialog.locator("[data-pin-submit]").click();
  await dialog.waitFor({ state: "detached", timeout: 8000 });
  await page.waitForTimeout(200);
}

try {
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.querySelector('[role="status"]'), null, { timeout: 15000 });
  await page.locator('input[type="file"]').first().setInputFiles(fixturePath);
  await page.waitForFunction(
    () => document.body.innerText.includes("real-world-sales.csv") && /1,?977 rows/.test(document.body.innerText),
    null,
    { timeout: 60000 }
  );
  await page.getByRole("button", { name: "I understand, continue" }).click();
  await waitAskReady();
  const revenueQuestion = "Calculate total revenue grouped by the Region column and display it as a bar chart.";
  const langSelect = page.locator('select:has(option[value="auto"])').first();

  // English, Hindi and Marathi analytical consistency for the same deterministic revenue grouping.
  const enAnswer = await askLocal(revenueQuestion, async (last) => {
    await last.locator("canvas").first().waitFor({ timeout: 30000 });
  });
  assert.equal(await enAnswer.locator("tbody tr").count(), 7, "English local SQL revenue table should have 7 rows");
  const enText = await enAnswer.innerText();
  assert.match(enText, /invalid and 3 ambiguous|excluded as NULL/i);
  const expectedTotal = expected.regionTotals.Pune.toLocaleString("en-US", { maximumFractionDigits: 2 });
  assert.ok(
    enText.includes(expectedTotal) || enText.includes(String(Math.round(expected.regionTotals.Pune))),
    "Pune total missing from English local answer: " + enText.slice(0, 500)
  );

  await langSelect.selectOption("hi");
  const hiAnswer = await askLocal(revenueQuestion, async (last) => {
    await last.locator("canvas").first().waitFor({ timeout: 30000 });
  });
  assert.equal(await hiAnswer.locator("tbody tr").count(), 7, "Hindi local SQL revenue table should have 7 rows");
  const hiText = await hiAnswer.innerText();
  assert.match(hiText, /[\u0900-\u097F]/, "Hindi analytical description is not localized");
  assert.match(hiText, /revenue/, "original dataset column name was translated in Hindi");
  assert.match(hiText, /NULL/, "Hindi disclosure lost NULL exclusion statement");
  assert.ok(
    hiText.includes(expectedTotal) || hiText.includes(String(Math.round(expected.regionTotals.Pune))),
    "Pune total missing from Hindi local answer"
  );

  await langSelect.selectOption("mr");
  const mrAnswer = await askLocal(revenueQuestion, async (last) => {
    await last.locator("canvas").first().waitFor({ timeout: 30000 });
  });
  assert.equal(await mrAnswer.locator("tbody tr").count(), 7, "Marathi local SQL revenue table should have 7 rows");
  const mrText = await mrAnswer.innerText();
  assert.match(mrText, /[\u0900-\u097F]/, "Marathi analytical description is not localized");
  assert.match(mrText, /revenue/, "original dataset column name was translated in Marathi");
  assert.ok(
    mrText.includes(expectedTotal) || mrText.includes(String(Math.round(expected.regionTotals.Pune))),
    "Pune total missing from Marathi local answer"
  );
  console.log("[languages] en/hi/mr local revenue answers: 7 rows, same Pune total, localized descriptions, column name preserved");

  // Marathi voice availability handling: headless mock has only English/Hindi voices.
  await page.locator('select[aria-label="Interface language"]').selectOption("mr");
  await page.waitForTimeout(400);
  const playMr = page.locator('button[aria-label="उत्तर ऐकवा"]').last();
  await playMr.waitFor({ timeout: 10000 });
  await playMr.click();
  await page.waitForFunction(
    () => document.body.innerText.includes("या भाषेसाठी कोणताही आवाज उपलब्ध नाही"),
    null,
    { timeout: 10000 }
  );
  const voiceNotice = await page.locator("body").innerText();
  assert.match(voiceNotice, /ऑडिओ चालवला नाही/, "Marathi no-voice explanation missing");
  console.log("[voice] Marathi answer with no Marathi voice shows availability message and does not play audio");

  await page.locator('select[aria-label="इंटरफेस भाषा"], select[aria-label="Interface language"]').first().selectOption("en");
  await page.waitForTimeout(400);
  await langSelect.selectOption("en");
  await page.waitForTimeout(300);

  // Pin the deterministic local SQL grouped SUM result. It must be recalculable, not a snapshot.
  await pinHeader({ newDashboard: "Local SQL QA" });
  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page.waitForURL("**/dashboard", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll("[data-dashboard-card]").length === 1, null, {
    timeout: 15000,
  });
  await page.waitForFunction(() => !document.body.innerText.includes("Computing"), null, { timeout: 15000 });
  await page.waitForTimeout(700);
  const dashCard = page.locator("[data-dashboard-card]").first();
  const cardTitle = (await dashCard.locator("h3").first().innerText()).trim();
  console.log("[dashboard] local card title:", cardTitle);
  assert.equal(await dashCard.locator("[data-card-status]").getAttribute("data-card-status"), "ready");
  assert.match((await dashCard.innerText()).replace(/\s+/g, " "), /\b7\s+Rows\b/i);
  assert.equal(await dashCard.locator("[data-card-status]").getAttribute("data-card-status"), "ready");
  console.log("[pin] deterministic local SQL card is recalculable (Ready, 7 rows), not a snapshot");

  // Compatible dashboard filter recalculates the pinned local SQL card from source rows.
  const filterBar = page.locator("[data-dashboard-filters]");
  await filterBar.locator("[data-filter-column]").selectOption("region");
  await filterBar.locator("[data-filter-kind]").selectOption("geo");
  const valueSelect = filterBar.locator("[data-filter-values]");
  const delhiValues = await valueSelect.evaluate((el) =>
    [...el.options].filter((o) => /delhi/i.test(o.textContent ?? o.value)).map((o) => o.value)
  );
  assert.ok(delhiValues.length > 0, "Delhi option missing from geographic filter values");
  await valueSelect.selectOption(delhiValues);
  await filterBar.locator("[data-filter-add]").click();
  await page.waitForFunction(
    () => {
      const card = document.querySelector("[data-dashboard-card]");
      const status = card?.querySelector("[data-card-status]")?.getAttribute("data-card-status");
      return status === "ready" && /\b1\s+Rows?\b/i.test(card?.innerText ?? "");
    },
    null,
    { timeout: 15000 }
  );
  const typeSelect = dashCard.locator('select[aria-label="Chart type"]').first();
  await typeSelect.selectOption("table");
  await dashCard.locator("table").waitFor({ timeout: 10000 });
  const filteredText = (await dashCard.innerText()).replace(/\s+/g, " ");
  assert.match(filteredText, /Delhi/);
  assert.ok(
    filteredText.includes("3,629,174.8") ||
      filteredText.includes("3629174.8") ||
      filteredText.includes("3,629,175") ||
      filteredText.includes("3.63M"),
    "filtered Delhi total missing: " + filteredText.slice(0, 600)
  );
  assert.equal(await dashCard.locator("[data-card-status]").getAttribute("data-card-status"), "ready");
  await typeSelect.selectOption("bar");
  await dashCard.locator("canvas").first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await page.waitForFunction(
    () => {
      const card = document.querySelector("[data-dashboard-card]");
      return /\b7\s+Rows\b/i.test(card?.innerText ?? "") && !document.body.innerText.includes("Computing");
    },
    null,
    { timeout: 15000 }
  );
  console.log("[filter] compatible geographic filter recalculates local SQL card to Delhi total and reset restores 7 rows");

  // Cross-filtering from the local SQL bar chart itself.
  const canvas = dashCard.locator("canvas").first();
  await canvas.waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
  await canvas.scrollIntoViewIfNeeded();
  let crossApplied = false;
  let successFrac = 0;
  for (const frac of [0.16, 0.2, 0.24, 0.28, 0.12, 0.32, 0.5]) {
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + box.width * frac, box.y + box.height * 0.5);
    await page.waitForTimeout(600);
    const notices = await page.locator('[role="status"]').allInnerTexts();
    if (notices.some((t) => t.includes("Filter applied:"))) {
      crossApplied = true;
      successFrac = frac;
      break;
    }
    if (notices.some((t) => t.includes("Selection filter cleared"))) await page.waitForTimeout(300);
  }
  assert.ok(crossApplied, "clicking a local SQL bar did not apply a cross-filter");
  await page.waitForFunction(
    () => {
      const card = document.querySelector("[data-dashboard-card]");
      const status = card?.querySelector("[data-card-status]")?.getAttribute("data-card-status");
      return status === "ready" && /\b1\s+Rows?\b/i.test(card?.innerText ?? "");
    },
    null,
    { timeout: 15000 }
  );
  assert.equal(await dashCard.locator("[data-card-status]").getAttribute("data-card-status"), "ready");
  const crossText = await dashCard.innerText();
  assert.ok(!/snapshot/i.test(crossText), "cross-filtered local card became a snapshot");
  console.log("[cross-filter] local SQL bar click recalculated card to 1 filtered row");
  {
    await canvas.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + box.width * successFrac, box.y + box.height * 0.5);
    await page.waitForTimeout(500);
  }
  const afterClear = await page.locator('[role="status"]').allInnerTexts();
  if (!afterClear.some((t) => t.includes("Selection filter cleared"))) {
    const reset = page.getByRole("button", { name: "Reset filters" });
    if (await reset.isEnabled()) await reset.click();
  }
  await page.waitForFunction(
    () => /\b7\s+Rows\b/i.test(document.querySelector("[data-dashboard-card]")?.innerText ?? ""),
    null,
    { timeout: 15000 }
  );
  console.log("[cross-filter] cleared and restored 7 rows");

  // PNG and PDF exports of the recalculated local card.
  const [png] = await Promise.all([
    page.waitForEvent("download", { timeout: 20000 }),
    dashCard.getByRole("button", { name: "PNG" }).click(),
  ]);
  const pngPath = path.join(root, "tmp", "final-production-local-card.png");
  await png.saveAs(pngPath);
  const pngBytes = fs.readFileSync(pngPath);
  assert.equal(pngBytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.ok(pngBytes.length > 10000, "PNG unexpectedly small");
  console.log("[export PNG]", png.suggestedFilename(), pngBytes.length, "bytes");

  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await page.waitForTimeout(700);
  assert.ok(await page.locator("[data-print-summary]").isVisible(), "print summary hidden");
  const pdfPath = path.join(root, "tmp", "final-production-local-dashboard.pdf");
  const pdf = await page.pdf({ path: pdfPath, format: "A4", landscape: true, printBackground: true });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 15000, "PDF too small");
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.waitForTimeout(400);
  console.log("[export PDF]", pdf.length, "bytes");

  // Responsive layout on dashboard and analyst pages.
  for (const width of [820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(400);
    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      cards: document.querySelectorAll("[data-dashboard-card]").length,
    }));
    assert.equal(layout.cards, 1);
    assert.ok(layout.scrollWidth <= layout.innerWidth + 2, `dashboard overflow at ${width}px`);
    await page.screenshot({ path: path.join(root, "tmp", `final-production-dashboard-${width}.png`), fullPage: false });
  }
  await page.setViewportSize({ width: 1366, height: 900 });

  assert.equal(apiRequests.filter((r) => r.path === "/api/generate-query").length, 0, "local flows must not call providers");
  const blocked = [...externalHosts].filter((h) => h !== "cdn.jsdelivr.net");
  assert.equal(blocked.length, 0, "unexpected external hosts: " + blocked.join(", "));
  assert.equal(pageErrors.length, 0, "page errors: " + pageErrors.join(" | "));
  console.log("[privacy] 0 provider calls, external hosts:", [...externalHosts].join(", ") || "none", "errors=0");
  console.log("FINAL PRODUCTION LOCAL QA PASS");
} finally {
  await browser.close();
  await server.close();
}
