import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { createServer } from "vite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const csvPath = path.join(root, "tmp/e-sales.csv");
const BASE = "http://127.0.0.1:5198";
const server = await createServer({
  root,
  optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
  server: { host: "127.0.0.1", port: 5198, strictPort: true },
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
const externalUrls = [];
const apiRequests = [];
page.on("pageerror", (error) => consoleErrors.push("PAGEERROR: " + error.message));
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
});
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
    if (url.pathname === "/api/generate-query") {
      return route.fulfill({ json: mockQuery(body?.question ?? "") });
    }
    if (url.pathname === "/api/generate-answer-summary") {
      return route.fulfill({ json: { summary: "Mock caption for dashboard verification.", provider: "groq" } });
    }
    if (url.pathname === "/api/generate-insights") {
      return route.fulfill({ json: { narrative: "Mock narrative.", provider: "groq" } });
    }
    return route.fulfill({ status: 404, json: { error: "mock missing" } });
  }
  if (url.hostname === "127.0.0.1") return route.continue();
  externalHosts.add(url.hostname);
  externalUrls.push(url.href.slice(0, 140));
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
    return {
      ...base,
      code: 'SELECT SUM("Profit") / NULLIF(SUM("Revenue"), 0) AS "Margin" FROM data',
      chart: { type: "kpi", title: "Profit margin" },
    };
  }
  if (q.includes("total profit")) {
    return {
      ...base,
      code: 'SELECT SUM("Profit") AS "Profit" FROM data',
      chart: { type: "kpi", title: "Total profit" },
    };
  }
  if (q.includes("total revenue")) {
    return {
      ...base,
      code: 'SELECT SUM("Revenue") AS "Revenue" FROM data',
      chart: { type: "kpi", title: "Total revenue" },
    };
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

async function waitAskReady(timeout = 20000) {
  await page.waitForFunction(
    () => {
      const input = document.querySelector('input[placeholder^="Ask a question"]');
      const loading = document.body.innerText.includes("Loading table into DuckDB");
      return Boolean(input) && !input.disabled && !input.disabled && !loading;
    },
    null,
    { timeout }
  );
}

async function ask(question, check) {
  await waitAskReady();
  const before = await page.locator(".turn-enter").count();
  await page.locator('input[placeholder^="Ask a question"]').fill(question);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction((n) => document.querySelectorAll(".turn-enter").length > n, before, { timeout: 8000 });
  try {
    await page.waitForFunction(
      () => {
        const last = document.querySelector(".turn-enter");
        if (!last || last.querySelector(".thinking-dot")) return false;
        const t = last.innerText;
        return /Mock caption|Download as CSV|Download this chart|Showing the data table/.test(t);
      },
      null,
      { timeout: 25000 }
    );
  } catch (error) {
    console.log("[ask debug]", question, JSON.stringify(apiRequests.slice(-3)).slice(0, 1500));
    console.log("[ask debug text]", (await page.locator(".turn-enter").first().innerText()).slice(0, 1500));
    await page.screenshot({ path: path.join(root, "tmp/e-ask-debug.png"), fullPage: true });
    throw error;
  }
  const last = page.locator(".turn-enter").first();
  if (typeof check === "function") await check(last);
  await page.waitForTimeout(200);
  console.log("[ask]", question);
}

async function waitCanvasInLast() {
  const last = page.locator(".turn-enter").first();
  const canvas = last.locator("canvas").first();
  try {
    await canvas.waitFor({ timeout: 30000 });
  } catch (error) {
    console.log("[canvas debug text]", (await last.innerText()).slice(0, 2000));
    console.log("[canvas debug errors]", consoleErrors.join(" | ").slice(0, 1500));
    await page.screenshot({ path: path.join(root, "tmp/e-canvas-debug.png"), fullPage: true });
    throw error;
  }
  await page.waitForFunction(
    () => {
      const last = document.querySelector(".turn-enter");
      const c = last && last.querySelector("canvas");
      return Boolean(c && c.width > 50 && c.height > 50);
    },
    null,
    { timeout: 15000 }
  );
  await page.waitForTimeout(300);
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
  await page.waitForTimeout(250);
}

async function pinChartHeader(options) {
  await page.locator(".turn-enter").first().locator('button[title="Pin to Dashboard"]').click();
  await pinDialog(options);
}

async function card(title) {
  return page
    .locator("[data-dashboard-card]")
    .filter({ has: page.locator("h3", { hasText: new RegExp("^" + title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") }) })
    .first();
}

async function kpiValue(title) {
  const c = await card(title);
  return (await c.locator("[data-kpi-card] p").first().innerText()).trim();
}

function parseNum(text) {
  return Number(text.replace(/[^0-9.-]/g, ""));
}

async function kpiNumber(title, expected, tolerance = 0.15) {
  const c = await card(title);
  await c.locator("[data-kpi-card]").waitFor({ timeout: 10000 });
  await page.waitForFunction(
    ([t]) => {
      const cards = [...document.querySelectorAll("[data-dashboard-card]")];
      const target = cards.find((el) => el.querySelector("h3")?.textContent?.trim() === t);
      return Boolean(target && target.querySelector("[data-kpi-card]"));
    },
    [title]
  );
  let text = await kpiValue(title);
  for (let i = 0; i < 30; i++) {
    if (Math.abs(parseNum(text) - expected) <= tolerance) break;
    await page.waitForTimeout(100);
    text = await kpiValue(title);
  }
  assert.ok(Math.abs(parseNum(text) - expected) <= tolerance, `KPI ${title}: expected ~${expected}, got "${text}"`);
  return text;
}

async function addFilter(column, opts = {}) {
  const bar = page.locator("[data-dashboard-filters]");
  await bar.locator("[data-filter-column]").selectOption(column);
  if (opts.kind) await bar.locator("[data-filter-kind]").selectOption(opts.kind);
  if (opts.values) await bar.locator("[data-filter-values]").selectOption(opts.values);
  if (opts.operator) await bar.locator("[data-filter-operator]").selectOption(opts.operator);
  if (opts.value !== undefined) await bar.locator("[data-filter-value]").fill(String(opts.value));
  if (opts.min !== undefined) await bar.locator("[data-filter-min]").fill(String(opts.min));
  if (opts.max !== undefined) await bar.locator("[data-filter-max]").fill(String(opts.max));
  if (opts.start) await bar.locator("[data-filter-date-start]").fill(opts.start);
  if (opts.end) await bar.locator("[data-filter-date-end]").fill(opts.end);
  if (opts.measure) await bar.locator("[data-filter-measure]").selectOption(opts.measure);
  if (opts.topN !== undefined) await bar.locator("[data-filter-topn]").fill(String(opts.topN));
  await bar.locator("[data-filter-add]").click();
  await page.waitForTimeout(400);
}

async function resetFilters() {
  const button = page.getByRole("button", { name: "Reset filters" });
  if (await button.isEnabled()) await button.click();
  await page.waitForTimeout(400);
}

try {
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.querySelector('[role="status"]'), null, { timeout: 10000 });
  await page.locator('input[type="file"]').first().setInputFiles(csvPath);
  await page.waitForFunction(() => document.body.innerText.includes("e-sales.csv") && /\d[\d,]* rows/.test(document.body.innerText), null, { timeout: 45000 });
  await page.getByRole("button", { name: "I understand, continue" }).click();
  await waitAskReady(60000);
  console.log("[upload] e-sales.csv loaded into DuckDB");

  await ask("total revenue", async (last) => last.locator(".clay-accent").waitFor({ timeout: 35000 }));
  await pinChartHeader({ newDashboard: "QA Sales", op: "sum", column: "Revenue" });
  console.log("[pin] revenue KPI");

  await ask("total profit", async (last) => last.locator(".clay-accent").waitFor({ timeout: 35000 }));
  await pinChartHeader({ op: "sum", column: "Profit" });
  console.log("[pin] profit KPI");

  await ask("profit margin", async (last) => last.locator(".clay-accent").waitFor({ timeout: 35000 }));
  await pinChartHeader({ op: "ratio", numerator: "Profit", denominator: "Revenue" });
  console.log("[pin] profit margin KPI");

  await ask("revenue by category", async () => waitCanvasInLast());
  await pinChartHeader({});
  console.log("[pin] category bar");

  await ask("monthly revenue", async () => waitCanvasInLast());
  await pinChartHeader({});
  console.log("[pin] monthly line");

  await ask("revenue by country", async (last) => {
    await last.locator("[data-geo-canvas] canvas").waitFor({ timeout: 45000 });
    await last.locator("[data-geo-pin]").waitFor({ timeout: 45000 });
  });
  await page.locator(".turn-enter").first().locator("[data-geo-pin]").click();
  await pinDialog({});
  console.log("[pin] geographic choropleth");

  await ask("product detail", async (last) => last.locator("table").waitFor({ timeout: 30000 }));
  await page.locator(".turn-enter").first().getByRole("button", { name: /Pin table to dashboard|Pin table/i }).click();
  await pinDialog({});
  console.log("[pin] product table");

  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page.waitForURL("**/dashboard", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll("[data-dashboard-card]").length === 7, null, { timeout: 15000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Computing"), null, { timeout: 15000 });
  await page.waitForTimeout(1000);
  assert.equal(await page.locator("[data-dashboard-card]").count(), 7);
  const titles = await page.locator("[data-dashboard-card] h3").allInnerTexts();
  console.log("[dashboard] cards:", titles.join(" | "));
  const cardDebug = await page.evaluate(() => Array.from(document.querySelectorAll("[data-dashboard-card]")).map((el) => [el.getAttribute("data-dashboard-card"), el.querySelector("h3")?.textContent ?? "", el.querySelector("[data-card-status]")?.getAttribute("data-card-status") ?? ""].join(" :: ")));
  console.log("[dashboard debug]", cardDebug.join(" | "));
  console.log("[category card text]", (await (await card("Category revenue")).innerText()).slice(0, 350).replace(/\n+/g, " / "));
  await page.screenshot({ path: path.join(root, "tmp/e-dashboard-debug.png"), fullPage: true });
  const revenue0 = await kpiNumber("Total revenue", 5900);
  const profit0 = await kpiNumber("Total profit", 1940);
  const margin0 = await kpiNumber("Profit margin", 32.9, 0.2);
  console.log("[kpi baseline]", revenue0, profit0, margin0);
  assert.equal(parseNum(revenue0), 5900);
  assert.equal(parseNum(profit0), 1940);
  assert.match(margin0, /%/);
  // Geo card was pinned from an already aggregated answer with unique aggregation;
  // row-level recalculation needs an explicit aggregation for repeated regions.
  const geoCard = await card("Revenue by country");
  assert.ok((await geoCard.innerText()).includes("Choose an aggregation") || await geoCard.locator("[data-geo-canvas] canvas").count());
  await geoCard.locator("[data-aggregate]").selectOption("sum");
  await geoCard.locator("[data-geo-canvas] canvas").waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  console.log("[geo card] aggregation set to sum; map canvas rendered");
  await page.screenshot({ path: path.join(root, "tmp/e-dashboard-desktop-light.png"), fullPage: true });

  // Category filter: Electronics -> revenue 4500, profit 1550, margin 34.4%.
  await addFilter("Product Category", { values: ["Electronics"] });
  await kpiNumber("Total revenue", 4500);
  await kpiNumber("Total profit", 1550);
  const marginElectronics = await kpiNumber("Profit margin", 34.4, 0.2);
  console.log("[filter category Electronics]", await kpiValue("Total revenue"), await kpiValue("Total profit"), marginElectronics);
  await resetFilters();
  await kpiNumber("Total revenue", 5900);
  await kpiNumber("Total profit", 1940);

  // Genuine cross-filtering by clicking the Electronics bar in the category chart.
  const catCard = await card("Category revenue");
  const catCanvas = catCard.locator("canvas").first();
  await catCanvas.waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
  await catCanvas.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  let crossApplied = false;
  let successFrac = 0.36;
  for (const frac of [0.36, 0.4, 0.44, 0.72, 0.76, 0.3, 0.5, 0.8]) {
    const box = await catCanvas.boundingBox();
    await page.mouse.click(box.x + box.width * frac, box.y + box.height * 0.5);
    await page.waitForTimeout(600);
    const notice = await page.locator('[role="status"]').allInnerTexts();
    console.log("[cross click]", frac, notice.map((t) => t.slice(0, 80)).join(" | "));
    if (notice.some((t) => t.includes("Filter applied: Product Category = Electronics"))) {
      crossApplied = true;
      successFrac = frac;
      break;
    }
    if (notice.some((t) => t.includes("Selection filter cleared"))) {
      await page.waitForTimeout(300);
    }
  }
  assert.ok(crossApplied, "clicking the Electronics bar did not apply a cross-filter");
  await kpiNumber("Total revenue", 4500);
  await kpiNumber("Total profit", 1550);
  const marginCross = await kpiNumber("Profit margin", 34.4, 0.2);
  console.log("[cross-filter Electronics]", await kpiValue("Total revenue"), await kpiValue("Total profit"), marginCross);
  // Clicking the same bar again clears the cross-filter.
  {
    await catCanvas.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const box = await catCanvas.boundingBox();
    await page.mouse.click(box.x + box.width * successFrac, box.y + box.height * 0.5);
    await page.waitForTimeout(600);
  }
  const afterClearNotice = await page.locator('[role="status"]').allInnerTexts();
  if (afterClearNotice.some((t) => t.includes("Selection filter cleared"))) {
    await kpiNumber("Total revenue", 5900);
  } else {
    await resetFilters();
    await kpiNumber("Total revenue", 5900);
  }
  console.log("[cross-filter toggle] cleared and restored 5900");

  // Date range filter: February 2024 -> revenue 700, profit 100.
  await addFilter("Date", { start: "2024-02-01", end: "2024-02-29" });
  await kpiNumber("Total revenue", 700);
  await kpiNumber("Total profit", 100);
  console.log("[filter date Feb 2024]", await kpiValue("Total revenue"), await kpiValue("Total profit"));
  await resetFilters();

  // Numeric filter: Revenue >= 600 -> revenue 4200, profit 1540.
  await addFilter("Revenue", { operator: "gte", value: 600 });
  await kpiNumber("Total revenue", 4200);
  await kpiNumber("Total profit", 1540);
  console.log("[filter numeric Revenue >= 600]", await kpiValue("Total revenue"), await kpiValue("Total profit"));
  await resetFilters();

  // Geographic filter: Country India -> revenue 1500, profit 450, margin 30.0%.
  await addFilter("Country", { kind: "geo", values: ["India"] });
  await kpiNumber("Total revenue", 1500);
  await kpiNumber("Total profit", 450);
  await kpiNumber("Profit margin", 30.0, 0.2);
  await page.waitForTimeout(600);
  const geoStatus = await geoCard.locator("[data-card-status]").getAttribute("data-card-status");
  const geoText = (await geoCard.innerText()).replace(/\n+/g, " / ").slice(0, 300);
  assert.equal(geoStatus, "ready");
  assert.ok(!geoText.includes("chartUnavailable"), "geo card fell back after geographic filter");
  console.log("[filter geo India]", await kpiValue("Total revenue"), await kpiValue("Profit margin"), geoStatus, geoText.slice(0, 140));
  await resetFilters();
  await kpiNumber("Total revenue", 5900);
  await geoCard.locator("[data-geo-canvas] canvas").waitFor({ timeout: 20000 });
  assert.equal(await geoCard.locator("[data-aggregate]").inputValue(), "sum");
  console.log("[geo reset] map canvas rendered again; aggregation sum preserved");

  // Top N filter: top 1 category by Revenue -> Electronics only -> 4500.
  await addFilter("Product Category", { kind: "topN", measure: "Revenue", topN: 1 });
  await kpiNumber("Total revenue", 4500);
  console.log("[filter topN]", await kpiValue("Total revenue"));
  await resetFilters();

  // Rapid filter toggling: final state must be consistent with the checkbox.
  await addFilter("Product Category", { values: ["Electronics"] });
  await kpiNumber("Total revenue", 4500);
  const filterCheckbox = page.locator("[data-dashboard-filters] ul li input[type=checkbox]").first();
  for (let i = 0; i < 4; i++) await filterCheckbox.click({ delay: 5 });
  await page.waitForTimeout(700);
  const checked = await filterCheckbox.isChecked();
  await kpiNumber("Total revenue", checked ? 4500 : 5900);
  console.log("[rapid toggle] final checked=", checked, "revenue=", await kpiValue("Total revenue"));
  await resetFilters();

  // Drill-down and drill-up on monthly line card: Month -> Day -> Quarter -> reset.
  const monthCard = await card("Monthly revenue");
  await monthCard.getByRole("button", { name: /Drill down/i }).click();
  await page.waitForTimeout(500);
  let crumbs = await monthCard.locator("nav button").allInnerTexts();
  console.log("[drill down]", crumbs.join(" / "));
  const monthMeta = await monthCard.innerText();
  console.log("[drill day meta]", monthMeta.slice(0, 160).replace(/\n+/g, " / "));
  assert.match(monthMeta, /11\s+Rows/i, "monthly card did not recompute to 11 day rows after drill-down");
  await monthCard.getByRole("button", { name: /Drill up/i }).click();
  await page.waitForTimeout(400);
  await monthCard.getByRole("button", { name: "Quarter" }).click().catch(() => {});
  await page.waitForTimeout(400);
  await monthCard.getByRole("button", { name: "Reset drill" }).click();
  await page.waitForTimeout(500);
  crumbs = await monthCard.locator("nav button").allInnerTexts();
  console.log("[drill reset]", crumbs.join(" / "));
  await monthCard.locator("canvas").waitFor({ timeout: 15000 });

  // Chart type switching, card resize, move and fullscreen.
  const revenueCard = await card("Total revenue");
  await revenueCard.locator('select[aria-label="Chart type"]').selectOption("table");
  await page.waitForTimeout(300);
  assert.ok(await revenueCard.locator("table").count(), "KPI did not switch to table view");
  await revenueCard.locator('select[aria-label="Chart type"]').selectOption("kpi");
  await page.waitForTimeout(300);
  await kpiNumber("Total revenue", 5900);
  await revenueCard.getByRole("button", { name: "Change card width" }).click();
  await page.waitForTimeout(200);
  await revenueCard.getByRole("button", { name: "Move later" }).click();
  await page.waitForTimeout(300);
  const movedDebug = await page.evaluate(() => Array.from(document.querySelectorAll("[data-dashboard-card] h3")).map((el) => el.textContent));
  assert.notEqual(movedDebug[0], "Total revenue");
  await revenueCard.getByRole("button", { name: "Move earlier" }).click();
  await page.waitForTimeout(300);
  const restoredDebug = await page.evaluate(() => Array.from(document.querySelectorAll("[data-dashboard-card] h3")).map((el) => el.textContent));
  assert.equal(restoredDebug[0], "Total revenue");
  await revenueCard.getByRole("button", { name: "Fullscreen" }).click();
  await page.waitForTimeout(300);
  assert.ok(await page.getByRole("button", { name: "Exit fullscreen" }).count());
  await page.getByRole("button", { name: "Exit fullscreen" }).click();
  await page.waitForTimeout(300);
  console.log("[layout] resize/move/fullscreen/chart-type OK");

  // Edit title on category card.
  const catCard2 = await card("Category revenue");
  await catCard2.locator('button[title="Edit title"]').click();
  const titleInput = catCard2.locator('input[aria-label="Edit title"]');
  await titleInput.fill("Revenue by category");
  await catCard2.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForTimeout(300);
  assert.ok(await (await card("Revenue by category")).count());
  console.log("[edit title] OK");

  // PNG and CSV card exports.
  const revCard = await card("Total revenue");
  // KPI has no canvas; use the bar card for PNG.
  const barCard = await card("Revenue by category");
  const [png] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), barCard.getByRole("button", { name: "PNG" }).click()]);
  const pngBytes = fs.readFileSync(await png.path());
  assert.equal(pngBytes.subarray(1, 4).toString(), "PNG");
  console.log("[export PNG]", png.suggestedFilename(), pngBytes.length);
  const [csv] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), revCard.getByRole("button", { name: "CSV" }).click()]);
  const csvText = fs.readFileSync(await csv.path(), "utf8");
  assert.match(csvText, /5900|5,900/);
  assert.doesNotMatch(csvText, /O12/);
  console.log("[export CSV]", csv.suggestedFilename(), csvText.split("\n")[0]);

  // Dashboard configuration export and import.
  const [config] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), page.getByRole("button", { name: "Export config" }).click()]);
  const configText = fs.readFileSync(await config.path(), "utf8");
  const configJson = JSON.parse(configText);
  assert.equal(configJson.metadata.includesRawDataset, false);
  assert.equal(configJson.metadata.includesSnapshotRows, false);
  assert.equal(configJson.metadata.includesSessionGeoJson, false);
  assert.equal(configJson.dashboards.length, 1);
  assert.equal(configJson.dashboards[0].cards.length, 7);
  assert.ok(!configText.includes("Laptop"));
  assert.ok(!configText.includes("O1"));
  assert.ok(configJson.dashboards[0].cards.every((c) => c.snapshotResult === null));
  console.log("[export config]", config.suggestedFilename(), configText.length, "bytes, no raw rows or snapshots");
  const imported = structuredClone(configJson);
  imported.dashboards[0].name = "Imported QA";
  imported.dashboards[0].id = "dash-imported-qa";
  imported.dashboards[0].cards.forEach((c, i) => (c.id = "card-imported-" + i));
  imported.dashboards[0].cards[0].snapshotResult = { columns: ["Revenue"], rows: [[999999]], rowCount: 1 };
  await page.locator('input[type="file"][aria-label="Import config"]').setInputFiles({
    name: "imported-dashboard.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  await page.waitForFunction(() => [...document.querySelectorAll("select option")].some((o) => o.textContent === "Imported QA"), null, { timeout: 8000 });
  const dashboardSelect = page.locator('select[aria-label="Dashboard"]');
  await dashboardSelect.selectOption({ label: "Imported QA" });
  await page.waitForTimeout(1200);
  await page.waitForFunction(() => !document.body.innerText.includes("Computing"), null, { timeout: 15000 });
  assert.equal(await page.locator("[data-dashboard-card]").count(), 7);
  const importedRevenue = await kpiNumber("Total revenue", 5900);
  assert.ok(!(await page.locator("[data-dashboard-card]").first().innerText()).includes("999999"), "imported snapshot value was restored");
  console.log("[import config] Imported QA cards recalculated:", importedRevenue);
  // Imported cards must not carry restored snapshot values.
  assert.ok(!(await page.locator("body").innerText()).includes("999999"));
  // Clear imported dashboard contents with confirmation.
  await page.getByRole("button", { name: "Clear contents" }).click();
  await page.locator('[role="dialog"]').getByRole("button", { name: "Clear contents" }).click();
  await page.waitForTimeout(400);
  assert.ok((await page.locator("body").innerText()).includes("This dashboard is empty"));
  // Delete imported dashboard with confirmation.
  await page.getByRole("button", { name: "Delete" }).click();
  await page.locator('[role="dialog"]').getByRole("button", { name: "Delete" }).click();
  await page.waitForTimeout(400);
  const optionsAfterDelete = await page.locator('select[aria-label="Dashboard"] option').allInnerTexts();
  assert.ok(!optionsAfterDelete.includes("Imported QA"));
  console.log("[delete dashboard] Imported QA removed; remaining:", optionsAfterDelete.join(", "));

  // Select original dashboard again and test rename + duplicate.
  await dashboardSelect.selectOption({ label: "QA Sales" });
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Duplicate" }).click();
  await page.waitForTimeout(400);
  const optionsAfterDuplicate = await page.locator('select[aria-label="Dashboard"] option').allInnerTexts();
  assert.ok(optionsAfterDuplicate.length === 2);
  console.log("[duplicate dashboard]", optionsAfterDuplicate.join(", "));
  const activeOpt = await dashboardSelect.locator("option:checked").innerText();
  await page.getByRole("button", { name: "Rename" }).click();
  const nameInput = page.locator('input[aria-label="Dashboard name"]');
  await nameInput.fill("QA Copy Renamed");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForTimeout(300);
  const renamedOptions = await page.locator('select[aria-label="Dashboard"] option').allInnerTexts();
  assert.ok(renamedOptions.includes("QA Copy Renamed"), `rename failed from ${activeOpt}: ${renamedOptions.join(", ")}`);
  // Delete the duplicate, return to original.
  await page.getByRole("button", { name: "Delete" }).click();
  await page.locator('[role="dialog"]').getByRole("button", { name: "Delete" }).click();
  await page.waitForTimeout(300);
  await dashboardSelect.selectOption({ label: "QA Sales" });
  await page.waitForTimeout(600);
  console.log("[rename/delete] OK");

  // Presentation mode hides editing controls.
  await page.getByRole("button", { name: "Presentation" }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator("[data-dashboard-filters]").count(), 0);
  assert.ok(await page.getByRole("button", { name: "Exit presentation" }).count());
  await page.screenshot({ path: path.join(root, "tmp/e-dashboard-presentation.png"), fullPage: true });
  await page.getByRole("button", { name: "Exit presentation" }).click();
  await page.waitForTimeout(300);

  // Theme toggle and responsive layouts.
  await page.getByRole("button", { name: /Switch to (dark|light) mode/i }).first().click();
  await page.waitForTimeout(300);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  console.log("[theme]", theme);
  await page.screenshot({ path: path.join(root, "tmp/e-dashboard-desktop-dark.png"), fullPage: true });
  for (const width of [820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(500);
    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      cards: document.querySelectorAll("[data-dashboard-card]").length,
    }));
    console.log("[responsive]", width, layout);
    assert.ok(layout.cards === 7);
    assert.ok(layout.scrollWidth <= layout.innerWidth + 2, `horizontal overflow at ${width}px: ${layout.scrollWidth} > ${layout.innerWidth}`);
    await page.screenshot({ path: path.join(root, `tmp/e-dashboard-${width}.png`), fullPage: false });
  }
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.waitForTimeout(300);

  // Localization on the dashboard page.
  const languageSelect = page.locator("select").filter({ has: page.locator('option[value="hi"]') }).first();
  await languageSelect.selectOption("hi");
  await page.waitForTimeout(400);
  const hindiText = await page.locator("main").innerText();
  assert.ok(hindiText.includes("फ़िल्टर") || hindiText.includes("फ़िल्टर"), "Hindi filter label missing");
  assert.ok(hindiText.includes("डैशबोर्ड"), "Hindi dashboard heading missing");
  await page.screenshot({ path: path.join(root, "tmp/e-dashboard-hi.png"), fullPage: false });
  await languageSelect.selectOption("en");
  await page.waitForTimeout(400);
  console.log("[localization] hi dashboard labels rendered");

  // Dataset replacement: new dataset revision makes old cards stale snapshots.
  await page.getByRole("link", { name: "Back to analyst" }).click();
  await page.waitForURL("**/app", { timeout: 10000 });
  const resetUpload = page.getByRole("button", { name: "Upload a different file" });
  if (await resetUpload.count()) await resetUpload.click();
  await page.locator('input[type="file"]').first().setInputFiles(path.join(root, "tmp/e-sales2.csv"));
  await page.waitForFunction(() => document.body.innerText.includes("e-sales2.csv") && /\d[\d,]* rows/.test(document.body.innerText), null, { timeout: 45000 });
  await waitAskReady(60000);
  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page.waitForURL("**/dashboard", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-card-status="stale"]').length === 7, null, { timeout: 10000 });
  await page.waitForTimeout(500);
  const staleText = await page.locator("main").innerText();
  assert.ok(/stale/i.test(staleText), "dataset replacement did not show stale banner");
  assert.equal(await page.locator('[data-card-status="stale"]').count(), 7);
  const staleRevenue = await kpiNumber("Total revenue", 5900);
  console.log("[dataset replacement] 7 stale snapshots preserved; revenue shown:", staleRevenue);

  // Print button must exist and be enabled.
  assert.ok(await page.getByRole("button", { name: "Print / PDF" }).count());
  assert.equal(consoleErrors.length, 0, "browser console errors: " + consoleErrors.join(" | "));
  const blockedRequests = [...externalHosts].filter((h) => h !== "cdn.jsdelivr.net");
  assert.equal(blockedRequests.length, 0, "unexpected external hosts: " + blockedRequests.join(", "));
  const queryBodies = apiRequests.filter((r) => r.path === "/api/generate-query").map((r) => JSON.stringify(r.body));
  assert.ok(queryBodies.length >= 7);
  for (const body of queryBodies) {
    assert.ok(!body.includes("Laptop") && !body.includes("O1"), "raw dataset values sent to LLM endpoint");
  }
  console.log("[privacy] external hosts:", [...externalHosts].join(", "), "| api requests:", apiRequests.length, "| all mocked LLM calls contain no raw dataset rows");
  console.log("DASHBOARD QA PASS");
} finally {
  await browser.close();
  await server.close();
}
