import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { createServer } from "vite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const csvPath = path.join(root, "tmp/e-sales.csv");
const BASE = "http://127.0.0.1:5200";
const server = await createServer({
  root,
  optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
  server: { host: "127.0.0.1", port: 5200, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 900 }, colorScheme: "light" });
const page = await context.newPage();
const consoleErrors = [];
const externalHosts = new Set();
const apiRequests = [];
const allRequests = [];
page.on("pageerror", (error) => consoleErrors.push("PAGEERROR: " + error.message));
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
});
page.on("request", (req) => allRequests.push(req.url()));
await context.route("**/*", (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.pathname.startsWith("/api/")) {
    let body = null;
    try {
      body = req.postData() ? JSON.parse(req.postData()) : null;
    } catch {
      body = { raw: req.postData() };
    }
    apiRequests.push({ path: url.pathname, body });
    if (url.pathname === "/api/generate-query") return route.fulfill({ json: mockQuery(body?.question ?? "") });
    if (url.pathname === "/api/generate-answer-summary") return route.fulfill({ json: { summary: "Mock caption for final dashboard verification.", provider: "groq" } });
    if (url.pathname === "/api/generate-insights") return route.fulfill({ json: { narrative: "Mock narrative.", provider: "groq" } });
    return route.fulfill({ status: 404, json: { error: "mock missing" } });
  }
  if (url.hostname === "127.0.0.1") return route.continue();
  externalHosts.add(url.hostname);
  if (url.hostname === "cdn.jsdelivr.net" && req.method() === "GET") return route.continue();
  return route.abort();
});

function mockQuery(question) {
  const q = question.toLowerCase();
  const base = { engine: "sql", explanation: "Mock SQL explanation", provider: "groq" };
  if (q.includes("revenue by category")) {
    return {
      ...base,
      code: 'SELECT "Product Category", SUM("Revenue") AS "Revenue" FROM data WHERE "Product Category" IS NOT NULL AND "Product Category" <> \'\' GROUP BY "Product Category" ORDER BY "Revenue" DESC',
      chart: { type: "bar", xAxis: "Product Category", yAxis: "Revenue", title: "Category revenue" },
    };
  }
  if (q.includes("monthly revenue")) {
    return {
      ...base,
      code: 'SELECT CAST("Date" AS DATE) AS "Date", SUM("Revenue") AS "Revenue" FROM data WHERE "Date" IS NOT NULL AND "Revenue" IS NOT NULL GROUP BY 1 ORDER BY 1',
      chart: { type: "line", xAxis: "Date", yAxis: "Revenue", title: "Monthly revenue" },
    };
  }
  if (q.includes("revenue by country")) {
    return {
      ...base,
      code: 'SELECT "Country", SUM("Revenue") AS "Revenue" FROM data WHERE "Country" IS NOT NULL AND "Country" <> \'\' GROUP BY "Country"',
      chart: { type: "choropleth", xAxis: "Country", yAxis: "Revenue", title: "Revenue by country" },
    };
  }
  if (q.includes("profit margin")) {
    return { ...base, code: 'SELECT SUM("Profit") / NULLIF(SUM("Revenue"), 0) AS "Margin" FROM data', chart: { type: "kpi", title: "Profit margin" } };
  }
  if (q.includes("total revenue")) {
    return { ...base, code: 'SELECT SUM("Revenue") AS "Revenue" FROM data', chart: { type: "kpi", title: "Total revenue" } };
  }
  if (q.includes("product detail")) {
    return {
      ...base,
      code: 'SELECT "Order ID", "Product", "Customer ID" FROM data WHERE "Product" IS NOT NULL LIMIT 20',
      chart: { type: "none", title: "Product detail" },
    };
  }
  return { ...base, code: 'SELECT COUNT(*) AS "Count" FROM data', chart: { type: "table", title: "Count" } };
}

async function waitAskReady(timeout = 60000) {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[placeholder^="Ask a question"]');
    const loading = document.body.innerText.includes("Loading table into DuckDB");
    return Boolean(input) && !input.disabled && !loading;
  }, null, { timeout });
}

async function ask(question, check) {
  await waitAskReady();
  const before = await page.locator(".turn-enter").count();
  await page.locator('input[placeholder^="Ask a question"]').fill(question);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction((n) => document.querySelectorAll(".turn-enter").length > n, before, { timeout: 8000 });
  await page.waitForFunction(() => {
    const last = document.querySelector(".turn-enter");
    if (!last || last.querySelector(".thinking-dot")) return false;
    return /Mock caption|Download as CSV|Download this chart|Showing the data table/.test(last.innerText);
  }, null, { timeout: 25000 });
  const last = page.locator(".turn-enter").first();
  if (check) await check(last);
  await page.waitForTimeout(200);
}

async function pinDialog(options = {}) {
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor({ timeout: 10000 });
  if (options.newDashboard) {
    const dest = dialog.locator("[data-pin-destination]");
    if ((await dest.inputValue()) !== "__new") await dest.selectOption("__new");
    await dialog.locator("input").first().fill(options.newDashboard);
  }
  if (options.op) await dialog.locator("[data-pin-op]").selectOption(options.op);
  if (options.numerator) await dialog.locator("[data-pin-numerator]").selectOption(options.numerator);
  if (options.denominator) await dialog.locator("[data-pin-denominator]").selectOption(options.denominator);
  if (options.column) await dialog.locator("[data-pin-column]").selectOption(options.column);
  await dialog.locator("[data-pin-submit]").click();
  await dialog.waitFor({ state: "detached", timeout: 8000 });
  await page.waitForTimeout(200);
}

async function pinHeader(options) {
  await page.locator(".turn-enter").first().locator('button[title="Pin to Dashboard"]').click();
  await pinDialog(options);
}

function card(title) {
  return page.locator("[data-dashboard-card]").filter({ has: page.locator("h3", { hasText: new RegExp("^" + title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") }) }).first();
}

const shotDir = path.join(root, "tmp");
try {
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.querySelector('[role="status"]'), null, { timeout: 10000 });
  await page.locator('input[type="file"]').first().setInputFiles(csvPath);
  await page.waitForFunction(() => document.body.innerText.includes("e-sales.csv") && /\d[\d,]* rows/.test(document.body.innerText), null, { timeout: 45000 });
  await page.getByRole("button", { name: "I understand, continue" }).click();
  await waitAskReady();

  await ask("total revenue", (last) => last.locator(".clay-accent").waitFor({ timeout: 35000 }));
  await pinHeader({ newDashboard: "Final QA", op: "sum", column: "Revenue" });
  await ask("profit margin", (last) => last.locator(".clay-accent").waitFor({ timeout: 35000 }));
  await pinHeader({ op: "ratio", numerator: "Profit", denominator: "Revenue" });
  await ask("revenue by category", () => page.locator(".turn-enter").first().locator("canvas").first().waitFor({ timeout: 30000 }));
  await pinHeader({});
  await ask("monthly revenue", () => page.locator(".turn-enter").first().locator("canvas").first().waitFor({ timeout: 30000 }));
  await pinHeader({});
  await ask("revenue by country", async (last) => {
    await last.locator("[data-geo-canvas] canvas").waitFor({ timeout: 45000 });
    await last.locator("[data-geo-pin]").waitFor({ timeout: 45000 });
  });
  await page.locator(".turn-enter").first().locator("[data-geo-pin]").click();
  await pinDialog({});
  await ask("product detail", (last) => last.locator("table").waitFor({ timeout: 30000 }));
  await page.locator(".turn-enter").first().getByRole("button", { name: /Pin table to dashboard|Pin table/i }).click();
  await pinDialog({});

  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page.waitForURL("**/dashboard", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll("[data-dashboard-card]").length === 6, null, { timeout: 15000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Computing"), null, { timeout: 15000 });
  await page.waitForTimeout(700);
  const geoCard = await card("Revenue by country");
  await geoCard.locator("[data-aggregate]").selectOption("sum");
  await geoCard.locator("[data-geo-canvas] canvas").waitFor({ timeout: 20000 });
  console.log("[cards] 6 cards loaded (KPI, bar, line, choropleth, table)");

  // Previous-period comparison on Total revenue: April 2024 = 600 vs March 2024 = 2,100.
  const revenueCard = await card("Total revenue");
  await revenueCard.locator("[data-enable-comparison]").check();
  await revenueCard.locator("[data-compare-current-start]").fill("2024-04-01");
  await revenueCard.locator("[data-compare-current-end]").fill("2024-04-30");
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll("[data-dashboard-card]")];
    const el = cards.find((c) => c.querySelector("h3")?.textContent?.trim() === "Total revenue");
    return Boolean(el && el.querySelector("[data-comparison-panel]"));
  }, null, { timeout: 10000 });
  await page.waitForTimeout(600);
  const compareText = (await revenueCard.locator("[data-comparison-panel]").innerText()).replace(/\s+/g, " ");
  assert.match(compareText, /2024-04-01/);
  assert.match(compareText, /2024-03-01/);
  assert.match(compareText, /Current period:\s*600/);
  assert.match(compareText, /Previous period:\s*2,100/);
  assert.match(compareText, /Absolute change:\s*-1,500/);
  assert.match(compareText, /Percent change:\s*-71\.429%/);
  console.log("[comparison]", compareText);

  // Target: 6000 higher-is-better against actual 5900.
  await revenueCard.locator("[data-enable-target]").check();
  await revenueCard.locator("[data-target-value]").fill("6000");
  await revenueCard.locator("[data-target-panel]").waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  const targetText = (await revenueCard.locator("[data-target-panel]").innerText()).replace(/\s+/g, " ");
  assert.match(targetText, /Target:\s*6,000/);
  assert.match(targetText, /Difference from target:\s*-100/);
  assert.match(targetText, /Percent of target:\s*98\.333/);
  assert.match(targetText, /Target not met/);
  console.log("[target]", targetText);

  // Percent metric comparison: percentage-point change must be distinct.
  await page.getByRole("link", { name: /Back to analyst/i }).count();
  const marginCard = await card("Profit margin");
  await marginCard.locator("[data-enable-comparison]").check();
  await marginCard.locator("[data-compare-current-start]").fill("2024-04-01");
  await marginCard.locator("[data-compare-current-end]").fill("2024-04-30");
  await marginCard.locator("[data-comparison-panel]").waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  const marginCompare = (await marginCard.locator("[data-comparison-panel]").innerText()).replace(/\s+/g, " ");
  assert.match(marginCompare, /Percentage-point change:/);
  assert.match(marginCompare, /Percent change:/);
  assert.match(marginCompare, /Current period:\s*33\.3%/);
  assert.doesNotMatch(marginCompare, /33,333/);
  console.log("[percent comparison]", marginCompare);

  // Combined dashboard image export.
  const beforeExportRequests = allRequests.length;
  const exportStarted = Date.now();
  const [png] = await Promise.all([
    page.waitForEvent("download", { timeout: 20000 }),
    page.locator("[data-export-dashboard-image]").click(),
  ]);
  const exportMs = Date.now() - exportStarted;
  const pngPath = path.join(shotDir, "f-dashboard-export.png");
  await png.saveAs(pngPath);
  const pngBytes = fs.readFileSync(pngPath);
  assert.equal(pngBytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(pngBytes.subarray(12, 16).toString(), "IHDR");
  const width = pngBytes.readUInt32BE(16);
  const height = pngBytes.readUInt32BE(20);
  assert.ok(width >= 800 && height >= 600, `unexpected PNG dimensions ${width}x${height}`);
  assert.ok(pngBytes.length > 30000, `PNG unexpectedly small: ${pngBytes.length}`);
  assert.equal(allRequests.length, beforeExportRequests, "image export made network requests");
  console.log("[dashboard PNG]", png.suggestedFilename(), `${pngBytes.length} bytes`, `${width}x${height}`, `exportMs=${exportMs}`);

  // Active filter information appears in print summary and export metadata.
  await page.locator("[data-filter-column]").selectOption("Product Category");
  await page.locator("[data-filter-values]").selectOption(["Electronics"]);
  await page.locator("[data-filter-add]").click();
  await page.waitForTimeout(500);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await page.waitForTimeout(900);
  assert.ok(await page.locator("[data-print-summary]").isVisible(), "print summary hidden");
  const summaryText = await page.locator("[data-print-summary]").innerText();
  assert.ok(summaryText.includes("Final QA"), "print summary missing title");
  assert.ok(summaryText.includes("Product Category in [Electronics]"), "print summary missing active filter");
  assert.ok(summaryText.includes("e-sales.csv"), "print summary missing dataset provenance");
  assert.ok(!(await page.locator("[data-dashboard-filters]").isVisible()), "filter controls visible in print");
  const pdfPath = path.join(shotDir, "f-dashboard-print.pdf");
  const pdf = await page.pdf({ path: pdfPath, format: "A4", landscape: true, printBackground: true });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 20000, `PDF too small: ${pdf.length}`);
  console.log("[print PDF]", `${pdf.length} bytes, summary visible, active filter included, controls hidden`);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await page.waitForTimeout(500);
  console.log("[print] light chart re-render and screen restore completed");

  // Category comparison without filter shows current=600, previous=2,100 (above). Now replace dataset -> stale state.
  await page.getByRole("link", { name: "Back to analyst" }).click();
  await page.waitForURL("**/app", { timeout: 10000 });
  const resetUpload = page.getByRole("button", { name: "Upload a different file" });
  if (await resetUpload.count()) await resetUpload.click();
  await page.locator('input[type="file"]').first().setInputFiles(path.join(root, "tmp/e-sales2.csv"));
  await page.waitForFunction(() => document.body.innerText.includes("e-sales2.csv") && /\d[\d,]* rows/.test(document.body.innerText), null, { timeout: 45000 });
  await waitAskReady();
  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page.waitForURL("**/dashboard", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-card-status="stale"]').length === 6, null, { timeout: 10000 });
  assert.ok((await (await card("Total revenue")).innerText()).includes("Stale"), "stale warning not shown after replacement");
  await page.locator("[data-remove-stale-cards]").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-dashboard-card]").length === 0, null, { timeout: 10000 });
  assert.equal(await page.locator('[data-card-status="stale"]').count(), 0);
  assert.ok((await page.locator("main").innerText()).includes("No cards yet") || (await page.locator("main").innerText()).includes("empty"), "empty state missing after stale removal");
  console.log("[dataset replacement] stale cards flagged, stale state cleared after explicit removal");

  // Privacy: storage, API payloads and network hosts.
  const storageDump = await page.evaluate(() => {
    const out = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      out.push(k + "=" + localStorage.getItem(k));
    }
    return out.join("\n");
  });
  assert.ok(!storageDump.includes("Laptop") && !storageDump.includes("O1,"), "raw dataset rows leaked to localStorage");
  const queryBodies = apiRequests.filter((r) => r.path === "/api/generate-query").map((r) => JSON.stringify(r.body));
  assert.ok(queryBodies.length >= 6);
  for (const body of queryBodies) assert.ok(!body.includes("Laptop") && !body.includes("O1"), "raw dataset values sent to LLM route");
  const blocked = [...externalHosts].filter((h) => h !== "cdn.jsdelivr.net");
  assert.equal(blocked.length, 0, "unexpected external hosts: " + blocked.join(", "));
  assert.equal(consoleErrors.length, 0, "console errors: " + consoleErrors.join(" | "));
  console.log("[privacy] external hosts:", [...externalHosts].join(", "), "| API calls:", apiRequests.length, "| localStorage has no dataset rows");
  console.log("FINAL DASHBOARD QA PASS");
} finally {
  await browser.close();
  await server.close();
}
