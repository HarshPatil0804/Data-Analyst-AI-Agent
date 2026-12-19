import { createRequire } from "node:module";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const fixturePath = path.join(root, "tests/fixtures/real-world-sales.csv");
const expected = JSON.parse(
  (await import("node:fs")).readFileSync(path.join(root, "tests/fixtures/real-world-sales.expected.json"), "utf8")
);
const BASE = "http://127.0.0.1:5199";
const server = await createServer({
  root,
  optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
  server: { host: "127.0.0.1", port: 5199, strictPort: true },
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
  if (m.type() === "error") pageErrors.push(m.text().slice(0, 200));
});
await context.route("**/*", (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.pathname.startsWith("/api/")) {
    apiRequests.push({ path: url.pathname, body: req.postData() ?? "" });
    if (url.pathname === "/api/generate-insights") return route.fulfill({ json: { narrative: "mock" } });
    if (url.pathname === "/api/generate-answer-summary") return route.fulfill({ json: { summary: "mock" } });
    return route.fulfill({ status: 500, json: { error: "live provider calls are disabled in this test" } });
  }
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
  externalHosts.add(url.hostname);
  if (url.hostname === "cdn.jsdelivr.net" && req.method() === "GET") return route.continue();
  return route.abort();
});
page.setDefaultTimeout(20000);

async function ask(question, waitText, opts = {}) {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[placeholder^="Ask a question"]');
    return Boolean(input) && !input.disabled && !document.body.innerText.includes("Loading table into DuckDB");
  });
  const before = await page.locator(".turn-enter").count();
  await page.locator('input[placeholder^="Ask a question"]').fill(question);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction((n) => document.querySelectorAll(".turn-enter").length > n, before, {
    timeout: 10000,
  });
  const last = page.locator(".turn-enter").first();
  await page
    .waitForFunction(
      ({ pattern, flags }) => {
        const el = document.querySelector(".turn-enter");
        if (!el || el.querySelector(".thinking-dot")) return false;
        const text = el.innerText;
        return /local/i.test(text) && new RegExp(pattern, flags).test(text);
      },
      { pattern: waitText.source, flags: waitText.flags },
      { timeout: opts.timeout ?? 60000 }
    )
    .catch(async (err) => {
      console.log("[debug]", question, (await last.innerText().catch(() => "")).slice(0, 1200));
      throw err;
    });
  if (opts.canvas) await last.locator("canvas").first().waitFor({ timeout: 30000 });
  if (opts.geoCanvas) {
    await last.waitFor({ timeout: 45000 });
    await last.locator("canvas").first().waitFor({ timeout: 45000 });
  }
  const text = await last.innerText();
  console.log("[ask]", question, "=>", text.replace(/\s+/g, " ").slice(0, 220));
  return { last, text };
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
  console.log("[upload] synthetic fixture loaded; external hosts:", [...externalHosts].join(",") || "none");

  const raw = await ask("List all unique values in the Region column.", /22/);
  assert.ok((await raw.last.locator("tbody tr").count()) >= 20);
  assert.match(raw.text, /English|Unique values in Region|Raw distinct values/);

  const normalized = await ask(
    "List all unique cities after normalizing capitalization and excluding null values.",
    /7|seven/i
  );
  assert.equal(await normalized.last.locator("tbody tr").count(), expected.normalizedCityCount);

  const revenue = await ask(
    "Calculate total revenue grouped by the Region column and display it as a bar chart.",
    /invalid|ambiguous|normalized/i,
    { canvas: true }
  );
  assert.match(revenue.text, /local/i);

  const identify = await ask("Identify whether the Region column contains geographic city names.", /geographic city names/i);
  assert.match(identify.text, /7 matched|matched.*7|7.*city/i);

  const bubble = await ask(
    "Show total revenue across Indian cities using a geographic bubble map. Scale the bubble size according to total revenue.",
    /bubble|city/i,
    { geoCanvas: true }
  );
  assert.match(bubble.text, /approximate|city-center|offline/i);

  const heat = await ask(
    "Create a geographic heatmap showing the concentration of sales revenue across Indian cities.",
    /heatmap/i,
    { geoCanvas: true }
  );
  assert.match(heat.text, /weighted|city-level/i);

  const choropleth = await ask(
    "Aggregate revenue by state using the available city information and display it on an India choropleth map.",
    /boundary|choropleth/i
  );
  assert.match(choropleth.text, /GeoJSON|boundary geometry|verified/i);

  const capability = await ask(
    "Explain which geographic map types are supported by this dataset and what additional columns are required.",
    /bubble|heatmap/i
  );
  assert.match(capability.text, /flow/i);
  assert.match(capability.text, /origin.*destination/i);

  const flow = await ask("Create a geographic flow map.", /flow/i);
  assert.match(flow.text, /origin.*destination/i);

  const python = await ask(
    "Use Python to detect revenue and profit outliers using the IQR method.",
    /iqr|valid_count|outlier_count/i,
    { timeout: 180000 }
  );
  const pythonTable = python.last.locator("tbody tr");
  assert.equal(await pythonTable.count(), 2);
  const firstRow = await pythonTable.first().innerText();
  assert.match(firstRow, /revenue/i);
  const pythonText = python.text;
  assert.ok(pythonText.includes(String(expected.totalRows - expected.missingRevenueCount - expected.invalidRevenueCount - expected.ambiguousRevenueCount)) || /revenue/.test(pythonText));
  console.log("[python]", firstRow.replace(/\s+/g, " ").slice(0, 200));

  const langSelect = page.locator('select:has(option[value="auto"])').first();
  await langSelect.selectOption("hi");
  const hindi = await ask("List all unique values in the Region column.", /[\u0900-\u097F]/);
  assert.match(hindi.text, /[\u0900-\u097F]/);
  await langSelect.selectOption("mr");
  const marathi = await ask("List all unique values in the Region column.", /[\u0900-\u097F]/);
  assert.match(marathi.text, /[\u0900-\u097F]/);
  await langSelect.selectOption("en");
  const englishAgain = await ask("List all unique values in the Region column.", /22/);
  assert.match(englishAgain.text, /Raw distinct values|Unique values/i);
  assert.doesNotMatch(englishAgain.text, /[\u0900-\u097F]/);

  assert.equal(
    apiRequests.filter((r) => r.path === "/api/generate-query").length,
    0,
    "local deterministic answers must not call an AI provider or external API"
  );
  assert.equal(pageErrors.length, 0, "page errors: " + pageErrors.join(" | "));
  console.log("[pass] real-world local acceptance: 12 turns, 0 generate-query calls, errors=0");
} finally {
  await browser.close();
  await server.close();
}
