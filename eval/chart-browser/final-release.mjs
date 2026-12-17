import { createRequire } from "node:module";
import { createServer } from "vite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const BASE = "http://127.0.0.1:5202";
const csvSmall = path.join(root, "tmp/e-sales.csv");
const csv100k = path.join(root, "tmp/g-sales-100k.csv");
const results = {
  meta: { date: new Date().toISOString(), node: process.version },
  darkLightExport: {},
  pdf: {},
  accessibility: {},
  localization: {},
  largeExport: {},
};

// Deterministic synthetic 100,000-row dataset (never shipped; ignored tmp only).
if (!fs.existsSync(csv100k)) {
  const countries = ["USA", "India", "Canada", "Germany", "Brazil", "France"];
  const categories = ["Electronics", "Furniture", "Clothing", "Food"];
  const products = ["Laptop", "Phone", "Chair", "Desk", "Shirt", "Jacket", "Bread", "Tea"];
  const lines = ['Order ID,Date,Country,Region,Product Category,Product,Quantity,Revenue,Cost,Profit,Customer ID'];
  for (let i = 0; i < 100000; i += 1) {
    const day = i % 365;
    const date = new Date(Date.UTC(2023, 0, 1 + day)).toISOString().slice(0, 10);
    const qty = (i % 5) + 1;
    const revenue = 20 + ((i * 37) % 980);
    const cost = Math.round(revenue * 0.62);
    const profit = revenue - cost;
    lines.push(`K${i},${date},${countries[i % countries.length]},${["North", "South", "East", "West"][i % 4]},${categories[i % 4]},${products[i % 8]},${qty},${revenue},${cost},${profit},C${i % 12500}`);
  }
  fs.writeFileSync(csv100k, lines.join("\n"));
}

const server = await createServer({
  root,
  optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
  server: { host: "127.0.0.1", port: 5202, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-precise-memory-info"],
});
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 900 }, colorScheme: "light" });
const page = await context.newPage();
const consoleErrors = [];
const externalHosts = new Set();
page.on("pageerror", (error) => consoleErrors.push("PAGEERROR: " + error.message));
page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300)); });
await context.route("**/*", (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.pathname.startsWith("/api/")) {
    let body = null;
    try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch { body = { raw: req.postData() }; }
    if (url.pathname === "/api/generate-query") return route.fulfill({ json: mockQuery(body?.question ?? "") });
    if (url.pathname === "/api/generate-answer-summary") return route.fulfill({ json: { summary: "Mock caption for release verification.", provider: "groq" } });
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
    return { ...base, code: 'SELECT "Product Category", SUM("Revenue") AS "Revenue" FROM data WHERE "Product Category" IS NOT NULL AND "Product Category" <> \'\' GROUP BY "Product Category" ORDER BY "Revenue" DESC', chart: { type: "bar", xAxis: "Product Category", yAxis: "Revenue", title: "Category revenue" } };
  }
  if (q.includes("monthly revenue")) {
    return { ...base, code: 'SELECT CAST("Date" AS DATE) AS "Date", SUM("Revenue") AS "Revenue" FROM data WHERE "Date" IS NOT NULL AND "Revenue" IS NOT NULL GROUP BY 1 ORDER BY 1', chart: { type: "line", xAxis: "Date", yAxis: "Revenue", title: "Monthly revenue" } };
  }
  if (q.includes("revenue by country")) {
    return { ...base, code: 'SELECT "Country", SUM("Revenue") AS "Revenue" FROM data WHERE "Country" IS NOT NULL AND "Country" <> \'\' GROUP BY "Country"', chart: { type: "choropleth", xAxis: "Country", yAxis: "Revenue", title: "Revenue by country" } };
  }
  if (q.includes("profit margin")) {
    return { ...base, code: 'SELECT SUM("Profit") / NULLIF(SUM("Revenue"), 0) AS "Margin" FROM data', chart: { type: "kpi", title: "Profit margin" } };
  }
  if (q.includes("total revenue")) {
    return { ...base, code: 'SELECT SUM("Revenue") AS "Revenue" FROM data', chart: { type: "kpi", title: "Total revenue" } };
  }
  if (q.includes("product detail")) {
    return { ...base, code: 'SELECT "Order ID", "Product", "Customer ID" FROM data WHERE "Product" IS NOT NULL LIMIT 20', chart: { type: "none", title: "Product detail" } };
  }
  return { ...base, code: 'SELECT COUNT(*) AS "Count" FROM data', chart: { type: "table", title: "Count" } };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
  await page.waitForFunction((n) => document.querySelectorAll(".turn-enter").length > n, before, { timeout: 10000 });
  await page.waitForFunction(() => {
    const last = document.querySelector(".turn-enter");
    if (!last || last.querySelector(".thinking-dot")) return false;
    return /Mock caption|Download as CSV|Download this chart|Showing the data table/.test(last.innerText);
  }, null, { timeout: 30000 });
  if (check) await check(page.locator(".turn-enter").first());
  await sleep(150);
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
  await sleep(150);
}
async function pinHeader(options) {
  await page.locator(".turn-enter").first().locator('button[title="Pin to Dashboard"]').click();
  await pinDialog(options);
}
function card(title) {
  return page.locator("[data-dashboard-card]").filter({ has: page.locator("h3", { hasText: new RegExp("^" + title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") }) }).first();
}
async function exportAndSave(file) {
  const before = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const started = Date.now();
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 25000 }),
    page.locator("[data-export-dashboard-image]").click(),
  ]);
  const ms = Date.now() - started;
  await dl.saveAs(file);
  const bytes = fs.readFileSync(file);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const after = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  return {
    file: path.relative(root, file).replaceAll("\\", "/"),
    bytes: bytes.length,
    width,
    height,
    durationMs: ms,
    heapBeforeMB: before === null ? null : Math.round((before / 1048576) * 10) / 10,
    heapAfterMB: after === null ? null : Math.round((after / 1048576) * 10) / 10,
  };
}
async function setLanguage(code) {
  const languageSelect = page.locator("select").filter({ has: page.locator('option[value="hi"]') }).first();
  await languageSelect.selectOption(code);
  await page.waitForFunction((c) => document.documentElement.lang === c, code, { timeout: 8000 });
  await sleep(250);
}
async function addCategoryFilter(value) {
  await page.locator("[data-filter-column]").selectOption("Product Category");
  await page.locator("[data-filter-values]").selectOption([value]);
  await page.locator("[data-filter-add]").click();
  await page.waitForTimeout(300);
}
async function resetFilters() {
  const reset = page.getByRole("button", { name: "Reset filters" });
  if (await reset.isEnabled()) await reset.click();
  await page.waitForTimeout(300);
}

try {
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.querySelector('[role="status"]'), null, { timeout: 10000 });
  await page.locator('input[type="file"]').first().setInputFiles(csvSmall);
  await page.waitForFunction(() => document.body.innerText.includes("e-sales.csv") && /\d[\d,]* rows/.test(document.body.innerText), null, { timeout: 45000 });
  const consent = page.getByRole("button", { name: "I understand, continue" });
  if (await consent.count()) await consent.click();
  await waitAskReady();

  await ask("total revenue", (last) => last.locator(".clay-accent").waitFor({ timeout: 35000 }));
  await pinHeader({ newDashboard: "बिक्री QA – ₹", op: "sum", column: "Revenue" });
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
  await sleep(800);
  const geo = card("Revenue by country");
  await geo.locator("[data-aggregate]").selectOption("sum");
  await geo.locator("[data-geo-canvas] canvas").waitFor({ timeout: 20000 });
  await sleep(400);

  // Add comparison + target to revenue KPI for export/dark/PDF inspection.
  const revenue = card("Total revenue");
  await revenue.locator("[data-enable-comparison]").check();
  await revenue.locator("[data-compare-current-start]").fill("2024-04-01");
  await revenue.locator("[data-compare-current-end]").fill("2024-04-30");
  await revenue.locator("[data-enable-target]").check();
  await revenue.locator("[data-target-value]").fill("6000");
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll("[data-dashboard-card]")];
    const el = cards.find((c) => c.querySelector("h3")?.textContent?.trim() === "Total revenue");
    return Boolean(el?.querySelector("[data-comparison-panel]") && el?.querySelector("[data-target-panel]"));
  }, null, { timeout: 10000 });
  await sleep(500);

  // Light combined export.
  const light = await exportAndSave(path.join(root, "tmp/g-export-light.png"));
  results.darkLightExport.light = light;
  assert.ok(light.width >= 2000 && light.height >= 2000, "light export dimensions");
  assert.ok(light.bytes > 100_000, "light export size");

  // Active filter + dark theme export.
  await addCategoryFilter("Electronics");
  await page.waitForFunction(() => !document.body.innerText.includes("Computing"), null, { timeout: 10000 });
  await page.getByRole("button", { name: /Switch to (dark|light) mode/i }).first().click();
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
  const dark = await exportAndSave(path.join(root, "tmp/g-export-dark.png"));
  results.darkLightExport.dark = dark;
  assert.ok(dark.width === light.width && dark.height === light.height, "dark export matches light dimensions");
  assert.ok(dark.bytes > 100_000, "dark export size");
  results.darkLightExport.darkFilterSummary = "Product Category in [Electronics]";

  // Browser print-to-PDF from dark theme + active filter; charts should force light palette.
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await page.waitForTimeout(1200);
  const printSummary = await page.locator("[data-print-summary]").innerText();
  results.pdf.summaryVisible = await page.locator("[data-print-summary]").isVisible();
  results.pdf.summaryHasUnicodeTitle = printSummary.includes("बिक्री QA – ₹");
  results.pdf.summaryHasFilter = printSummary.includes("Product Category in [Electronics]");
  results.pdf.controlsHidden = !(await page.locator("[data-dashboard-filters]").isVisible());
  results.pdf.printControlsHidden = await page.evaluate(() => {
    const visible = [...document.querySelectorAll("[data-dashboard-export-root] button, [data-dashboard-export-root] select, [data-dashboard-export-root] input, [data-kpi-config]")]
      .filter((el) => el.getClientRects().length > 0).length;
    return visible === 0;
  });
  const pdfPath = path.join(root, "tmp/g-dashboard-print.pdf");
  const pdfBytes = await page.pdf({ path: pdfPath, format: "A4", landscape: true, printBackground: true });
  results.pdf.file = "tmp/g-dashboard-print.pdf";
  results.pdf.bytes = pdfBytes.length;
  results.pdf.signature = pdfBytes.subarray(0, 5).toString();
  assert.equal(results.pdf.signature, "%PDF-");
  assert.ok(pdfBytes.length > 50_000, "PDF is non-empty");
  assert.equal(results.pdf.summaryVisible, true);
  assert.equal(results.pdf.summaryHasUnicodeTitle, true);
  assert.equal(results.pdf.summaryHasFilter, true);
  assert.equal(results.pdf.controlsHidden, true);
  assert.equal(results.pdf.printControlsHidden, true);
  await page.screenshot({ path: path.join(root, "tmp/g-print-media.png"), fullPage: true });
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /Switch to (dark|light) mode/i }).first().click();
  await page.waitForTimeout(500);

  // Accessibility audit with axe-core (automated) + keyboard/dialog checks.
  const axePath = path.join(root, "tmp/c-qa/node_modules/axe-core/axe.min.js");
  await resetFilters();
  await page.waitForFunction(() => !document.body.innerText.includes("Computing"), null, { timeout: 10000 });
  await page.addScriptTag({ path: axePath });
  async function runAxe(label) {
    const res = await page.evaluate(async () => {
      const out = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] });
      return out.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => n.target.join(" ")), details: v.nodes.slice(0, 3).map((n) => ({ html: n.html.slice(0, 180), summary: n.failureSummary })) }));
    });
    results.accessibility[label] = { violations: res };
    return res;
  }
  results.accessibility.dashboardLight = await runAxe("dashboardLight");
  // Automated contrast ratios for key dashboard text elements (computed styles, solid backgrounds).
  results.accessibility.contrast = await page.evaluate(() => {
    function parse(rgb) {
      const m = rgb.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(",").map((x) => Number(x.trim()));
      return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 };
    }
    function lum(c) {
      const s = [c.r, c.g, c.b].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
    }
    function bg(el) {
      let cur = el;
      while (cur) {
        const c = parse(getComputedStyle(cur).backgroundColor);
        if (c && c.a > 0.9) return c;
        cur = cur.parentElement;
      }
      return { r: 244, g: 242, b: 250, a: 1 };
    }
    const selectors = ["h1", "h3", "[data-dashboard-card] p", "[data-dashboard-card] button", "[data-filter-column]", "label span", "[data-comparison-panel] p", "[data-target-panel] p"];
    const out = [];
    for (const sel of selectors) {
      for (const el of [...document.querySelectorAll(sel)].slice(0, 20)) {
        const cs = getComputedStyle(el);
        const fg = parse(cs.color);
        if (!fg || fg.a < 0.5 || !el.offsetParent) continue;
        const b = bg(el);
        const l1 = lum(fg), l2 = lum(b);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        const size = parseFloat(cs.fontSize);
        const bold = Number(cs.fontWeight) >= 700;
        const large = size >= 24 || (bold && size >= 18.66);
        const required = large ? 3 : 4.5;
        if (ratio < required) out.push({ sel, text: (el.textContent || "").trim().slice(0, 40), ratio: Math.round(ratio * 100) / 100, required, color: cs.color });
      }
    }
    return { checkedSamples: out.length, failures: out.slice(0, 15) };
  });
  // Keyboard focus visibility and dialog focus management.
  await page.keyboard.press("Tab");
  results.accessibility.firstTabFocus = await page.evaluate(() => {
    const el = document.activeElement;
    const cs = el ? getComputedStyle(el) : null;
    return {
      tag: el?.tagName, text: (el?.textContent || "").trim().slice(0, 40), ariaLabel: el?.getAttribute("aria-label"),
      outline: cs?.outlineStyle, boxShadow: cs?.boxShadow,
    };
  });
  await page.getByRole("button", { name: "Clear contents" }).click();
  await page.waitForTimeout(250);
  results.accessibility.confirmDialog = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return {
      present: Boolean(dialog),
      ariaModal: dialog?.getAttribute("aria-modal"),
      labelledBy: dialog?.getAttribute("aria-labelledby"),
      labelText: dialog?.getAttribute("aria-labelledby") ? document.getElementById(dialog.getAttribute("aria-labelledby"))?.textContent?.slice(0, 60) : null,
      focusInsideDialog: Boolean(dialog && document.activeElement && dialog.contains(document.activeElement)),
      activeElement: document.activeElement?.tagName + ":" + (document.activeElement?.textContent || "").trim().slice(0, 30),
    };
  });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  results.accessibility.escapeClosesConfirm = (await page.locator('[role="dialog"]').count()) === 0;
  if (await page.locator('[role="dialog"]').count()) await page.getByRole("button", { name: "Cancel" }).click();

  // Mobile layout check + dashboard axe at 390px.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  results.accessibility.mobile = await page.evaluate(() => ({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, cards: document.querySelectorAll("[data-dashboard-card]").length }));
  results.accessibility.dashboardMobile = await runAxe("dashboardMobile");
  assert.equal(results.accessibility.dashboardLight.length, 0, "dashboard desktop axe violations");
  assert.equal(results.accessibility.dashboardMobile.length, 0, "dashboard mobile axe violations");
  assert.equal(results.accessibility.contrast.failures.length, 0, "sampled contrast failures");
  assert.equal(results.accessibility.confirmDialog.focusInsideDialog, true, "confirm dialog keeps focus");
  assert.equal(results.accessibility.escapeClosesConfirm, true, "Escape closes confirm dialog");
  assert.ok(results.accessibility.mobile.scrollWidth <= 390, "dashboard mobile overflow");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.waitForTimeout(300);

  // Localization audit for all 12 languages on dashboard.
  const languages = ["en", "hi", "mr", "gu", "ta", "te", "bn", "kn", "ml", "pa", "es", "fr"];
  for (const code of languages) {
    await setLanguage(code);
    const findings = await page.evaluate(() => {
      const text = document.body.innerText;
      const rawKeys = (text.match(/dashboard\.[a-zA-Z]/g) ?? []).slice(0, 5);
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      const emptyLabels = [...document.querySelectorAll("button, select, input")]
        .filter((el) => el.offsetParent && !el.getAttribute("aria-label") && !el.getAttribute("title") && !(el.textContent || "").trim() && !el.labels?.length && !el.closest("label"))
        .length;
      const kpi = document.querySelector("[data-kpi-card]")?.innerText?.trim().slice(0, 30) ?? "";
      return { lang: document.documentElement.lang, rawKeys, overflow, emptyLabels, kpi };
    });
    results.localization[code] = findings;
    assert.equal(findings.lang, code, `${code} document lang`);
    assert.equal(findings.rawKeys.length, 0, `${code} raw translation keys`);
    assert.equal(findings.overflow, false, `${code} desktop overflow`);
    assert.equal(findings.emptyLabels, 0, `${code} empty control labels`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  for (const code of languages) {
    await setLanguage(code);
    const mobile = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      const offenders = overflow ? [...document.querySelectorAll("body *")]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 2; })
        .slice(0, 8)
        .map((el) => ({ tag: el.tagName, cls: (el.getAttribute("class") || "").slice(0, 90), text: (el.textContent || "").trim().slice(0, 45), right: Math.round(el.getBoundingClientRect().right) })) : [];
      return { overflow, scrollWidth: document.documentElement.scrollWidth, offenders };
    });
    results.localization[code].mobileOverflow = mobile.overflow;
    results.localization[code].mobileScrollWidth = mobile.scrollWidth;
    if (mobile.offenders.length) results.localization[code].mobileOffenders = mobile.offenders;
    assert.equal(mobile.overflow, false, `${code} mobile 390px overflow`);
  }
  await setLanguage("en");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.waitForTimeout(400);

  // Large synthetic dataset: 100,000 rows.
  await page.getByRole("link", { name: "Back to analyst" }).click();
  await page.waitForURL("**/app", { timeout: 10000 });
  await sleep(300);
  const resetUpload = page.getByRole("button", { name: "Upload a different file" });
  if (await resetUpload.count()) await resetUpload.click();
  const uploadStarted = Date.now();
  await page.locator('input[type="file"]').first().setInputFiles(csv100k);
  await page.waitForFunction(() => document.body.innerText.includes("g-sales-100k.csv") && /100,?000/.test(document.body.innerText), null, { timeout: 90000 });
  await waitAskReady(90000);
  results.largeExport.uploadMs = Date.now() - uploadStarted;
  await ask("total revenue", (last) => last.locator(".clay-accent").waitFor({ timeout: 45000 }));
  await pinHeader({ newDashboard: "100k Export QA", op: "sum", column: "Revenue" });
  await ask("profit margin", (last) => last.locator(".clay-accent").waitFor({ timeout: 45000 }));
  await pinHeader({ op: "ratio", numerator: "Profit", denominator: "Revenue" });
  await ask("revenue by category", () => page.locator(".turn-enter").first().locator("canvas").first().waitFor({ timeout: 45000 }));
  await pinHeader({});
  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page.waitForURL("**/dashboard", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll("[data-dashboard-card]").length === 3, null, { timeout: 20000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Computing"), null, { timeout: 30000 });
  await sleep(800);
  results.largeExport.rows = 100000;
  results.largeExport.cards = 3;
  results.largeExport.kpiBefore = (await card("Total revenue").locator("[data-kpi-card]").innerText()).replace(/\s+/g, " ").slice(0, 80);

  // Recalculation latency on filter add/reset.
  const recalcStart = Date.now();
  await addCategoryFilter("Electronics");
  await page.waitForFunction(() => !document.body.innerText.includes("Computing") && document.querySelectorAll('[data-card-status="ready"]').length === 3, null, { timeout: 30000 });
  await page.waitForFunction(() => {
    const el = [...document.querySelectorAll("[data-dashboard-card]")].find((c) => c.querySelector("h3")?.textContent?.trim() === "Total revenue");
    const v = el?.querySelector("[data-kpi-card] p")?.textContent?.replace(/[^0-9.-]/g, "") ?? "";
    return Number(v) > 0 && Number(v) < 999999999;
  }, null, { timeout: 30000 });
  results.largeExport.filterRecalcMs = Date.now() - recalcStart;
  results.largeExport.kpiFiltered = (await card("Total revenue").locator("[data-kpi-card]").innerText()).replace(/\s+/g, " ").slice(0, 80);
  const resetStart = Date.now();
  await resetFilters();
  await page.waitForFunction(() => !document.body.innerText.includes("Computing") && document.querySelectorAll('[data-card-status="ready"]').length === 3, null, { timeout: 30000 });
  results.largeExport.filterResetMs = Date.now() - resetStart;
  await sleep(500);

  // Export with RAF gap measurement for main-thread blocking/responsiveness.
  await page.evaluate(() => {
    window.__rafGaps = [];
    let last = performance.now();
    const tick = (now) => { window.__rafGaps.push(now - last); last = now; window.__rafId = requestAnimationFrame(tick); };
    window.__rafId = requestAnimationFrame(tick);
  });
  const heapBefore = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const exportStart = Date.now();
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    page.locator("[data-export-dashboard-image]").click(),
  ]);
  const exportMs = Date.now() - exportStart;
  const exportFile = path.join(root, "tmp/g-export-100k.png");
  await dl.saveAs(exportFile);
  const exportBytes = fs.readFileSync(exportFile);
  const heapAfter = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const raf = await page.evaluate(() => {
    cancelAnimationFrame(window.__rafId);
    const gaps = window.__rafGaps.slice(1).sort((a, b) => b - a);
    return { samples: gaps.length, maxGapMs: Math.round((gaps[0] ?? 0) * 10) / 10, p95GapMs: Math.round((gaps[Math.floor(gaps.length * 0.05)] ?? 0) * 10) / 10 };
  });
  results.largeExport.export = {
    file: "tmp/g-export-100k.png",
    bytes: exportBytes.length,
    width: exportBytes.readUInt32BE(16),
    height: exportBytes.readUInt32BE(20),
    durationMs: exportMs,
    heapBeforeMB: heapBefore === null ? null : Math.round((heapBefore / 1048576) * 10) / 10,
    heapAfterMB: heapAfter === null ? null : Math.round((heapAfter / 1048576) * 10) / 10,
    rafGaps: raf,
  };
  assert.equal(exportBytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.ok(results.largeExport.export.width >= 2000 && results.largeExport.export.height >= 1500, "100k export dimensions");
  assert.ok(exportsIsFinite(results.largeExport.filterRecalcMs), "100k recalculation measured");
  function exportsIsFinite(value) { return Number.isFinite(value) && value >= 0; }
  results.meta.consoleErrorCount = consoleErrors.length;
  results.meta.consoleErrors = consoleErrors.slice(0, 10);
  results.meta.externalHosts = [...externalHosts];
  fs.writeFileSync(path.join(root, "tmp/g-final-release-results.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  console.log("FINAL RELEASE VERIFICATION PASS");
  console.log("CONSOLE ERRORS", consoleErrors.length);
  if (consoleErrors.length) process.exitCode = 1;
} catch (error) {
  results.error = String(error?.stack ?? error);
  fs.writeFileSync(path.join(root, "tmp/g-final-release-results.json"), JSON.stringify(results, null, 2));
  console.error("FINAL RELEASE VERIFICATION FAILED", error);
  console.error("partial results", JSON.stringify(results, null, 2).slice(0, 4000));
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
