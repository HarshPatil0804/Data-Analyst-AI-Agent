import { createRequire } from "node:module";
import { createServer, preview } from "vite";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const csvA = path.join(root, "tmp/e-sales.csv");
const csvB = path.join(root, "tmp/e-sales2.csv");
const SMOKE = process.argv.includes("--smoke");
const DURATION_MS = SMOKE ? 90_000 : Number(process.env.LIFECYCLE_MINUTES || 30) * 60_000;
const REPLACE_INTERVAL_MS = SMOKE ? 8_000 : Number(process.env.LIFECYCLE_REPLACE_MINUTES || 5) * 60_000;
const BASE = "http://127.0.0.1:5201";
const outFile = path.join(root, "tmp/g-lifecycle-results.json");
// Production build served by Vite preview (no HMR) is the default. Use
// LIFECYCLE_MODE=dev only for local debugging.
const PRODUCTION = process.env.LIFECYCLE_MODE !== "dev";
if (PRODUCTION && !fs.existsSync(path.join(root, "dist/index.html"))) {
  console.error("Production build not found: run npm run build before the lifecycle test.");
  process.exit(1);
}
let testedCommit = null;
let testedWorkingTree = [];
try {
  testedCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  testedWorkingTree = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" })
    .trim()
    .split("\n")
    .filter(Boolean);
} catch {
  // Git metadata is best-effort and never blocks the test.
}
const server = PRODUCTION
  ? await preview({
      root,
      preview: { host: "127.0.0.1", port: 5201, strictPort: true },
    })
  : await createServer({
      root,
      optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
      server: { host: "127.0.0.1", port: 5201, strictPort: true },
    });
if (!PRODUCTION) await server.listen();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-precise-memory-info", "--js-flags=--expose-gc"],
});
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 900 }, colorScheme: "light" });
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send("Performance.enable");
const consoleErrors = [];
const externalHosts = new Set();
const apiRequests = [];
page.on("pageerror", (error) => consoleErrors.push("PAGEERROR: " + error.message));
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
});
await page.addInitScript(() => {
  const inst = {
    listenerAdds: 0,
    listenerRemoves: 0,
    activeObservers: new Set(),
    observerObserves: 0,
    observerDisconnects: 0,
    activeObjectUrls: new Set(),
    objectUrlsCreated: 0,
    objectUrlsRevoked: 0,
    activeWorkers: new Set(),
    workersCreated: 0,
    workersTerminated: 0,
  };
  window.__inst = inst;
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (...args) {
    inst.listenerAdds += 1;
    return add.apply(this, args);
  };
  EventTarget.prototype.removeEventListener = function (...args) {
    inst.listenerRemoves += 1;
    return remove.apply(this, args);
  };
  const NativeRO = window.ResizeObserver;
  if (NativeRO) {
    window.ResizeObserver = class extends NativeRO {
      constructor(cb) {
        super(cb);
        inst.activeObservers.add(this);
      }
      observe(target, options) {
        inst.observerObserves += 1;
        return super.observe(target, options);
      }
      unobserve(target) {
        return super.unobserve(target);
      }
      disconnect() {
        inst.observerDisconnects += 1;
        inst.activeObservers.delete(this);
        return super.disconnect();
      }
    };
  }
  const createUrl = URL.createObjectURL.bind(URL);
  const revokeUrl = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (obj) => {
    const url = createUrl(obj);
    inst.activeObjectUrls.add(url);
    inst.objectUrlsCreated += 1;
    return url;
  };
  URL.revokeObjectURL = (url) => {
    if (inst.activeObjectUrls.delete(url)) inst.objectUrlsRevoked += 1;
    return revokeUrl(url);
  };
  const NativeWorker = window.Worker;
  if (NativeWorker) {
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        inst.activeWorkers.add(this);
        inst.workersCreated += 1;
      }
      terminate() {
        if (inst.activeWorkers.delete(this)) inst.workersTerminated += 1;
        return super.terminate();
      }
    };
  }
});
await context.route("**/*", (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.pathname.startsWith("/api/")) {
    let body = null;
    try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch { body = { raw: req.postData() }; }
    apiRequests.push({ path: url.pathname, body });
    if (url.pathname === "/api/generate-query") return route.fulfill({ json: mockQuery(body?.question ?? "") });
    if (url.pathname === "/api/generate-answer-summary") return route.fulfill({ json: { summary: "Mock caption for lifecycle verification.", provider: "groq" } });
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
  return { ...base, code: 'SELECT COUNT(*) AS "Count" FROM data', chart: { type: "table", title: "Count" } };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const counts = {
  cycles: 0,
  uploads: 0,
  datasetReplacements: 0,
  asks: 0,
  pins: 0,
  filterAdds: 0,
  filterResets: 0,
  crossFilterClicks: 0,
  crossFilterApplied: 0,
  chartSwitches: 0,
  geoTableSwitches: 0,
  geoRendered: 0,
  dashboardDuplicates: 0,
  dashboardDeletes: 0,
  configExports: 0,
  imageExports: 0,
  themeToggles: 0,
  languageSwitches: 0,
  operationErrors: 0,
};
const errorSamples = [];
function opError(stage, error) {
  counts.operationErrors += 1;
  if (errorSamples.length < 20) errorSamples.push(`${stage}: ${String(error?.message ?? error).slice(0, 180)}`);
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
  await page.waitForFunction((n) => document.querySelectorAll(".turn-enter").length > n, before, { timeout: 10000 });
  await page.waitForFunction(() => {
    const last = document.querySelector(".turn-enter");
    if (!last || last.querySelector(".thinking-dot")) return false;
    return /Mock caption|Download as CSV|Download this chart|Showing the data table/.test(last.innerText);
  }, null, { timeout: 30000 });
  if (check) await check(page.locator(".turn-enter").first());
  await sleep(120);
  counts.asks += 1;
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
  await sleep(120);
  counts.pins += 1;
}
async function pinHeader(options) {
  await page.locator(".turn-enter").first().locator('button[title="Pin to Dashboard"]').click();
  await pinDialog(options);
}
function card(title) {
  return page.locator("[data-dashboard-card]").filter({ has: page.locator("h3", { hasText: new RegExp("^" + title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$") }) }).first();
}

async function uploadAndPin(file, dashboardName, includeGeo = true) {
  await page.locator('input[type="file"]').first().setInputFiles(file);
  await page.waitForFunction((name) => document.body.innerText.includes(name) && /\d[\d,]* rows/.test(document.body.innerText), path.basename(file), { timeout: 45000 });
  const consent = page.getByRole("button", { name: "I understand, continue" });
  if (await consent.count()) await consent.click();
  try { await waitAskReady(); } catch (error) { console.log("[waitAskReady debug]", await page.evaluate(() => ({ text: document.body.innerText.slice(0, 1200), inputs: [...document.querySelectorAll("input")].map((i) => ({ ph: i.placeholder, disabled: i.disabled, type: i.type })) }))); throw error; }
  await sleep(300);
  counts.uploads += 1;
  await ask("total revenue", (last) => last.locator(".clay-accent").waitFor({ timeout: 35000 }));
  await pinHeader(dashboardName ? { newDashboard: dashboardName, op: "sum", column: "Revenue" } : { op: "sum", column: "Revenue" });
  await ask("profit margin", (last) => last.locator(".clay-accent").waitFor({ timeout: 35000 }));
  await pinHeader({ op: "ratio", numerator: "Profit", denominator: "Revenue" });
  await ask("revenue by category", () => page.locator(".turn-enter").first().locator("canvas").first().waitFor({ timeout: 30000 }));
  await pinHeader({});
  await ask("monthly revenue", () => page.locator(".turn-enter").first().locator("canvas").first().waitFor({ timeout: 30000 }));
  await pinHeader({});
  if (includeGeo) {
    await ask("revenue by country", async (last) => {
      try {
        await last.locator("[data-geo-canvas] canvas").waitFor({ timeout: 5000 });
      } catch {
        const selects = last.locator('[data-map="choropleth"] select');
        if ((await selects.count()) >= 2) {
          const opts = await selects.nth(0).locator("option").evaluateAll((els) => els.map((e) => e.value));
          if (opts.includes("Country")) await selects.nth(0).selectOption("Country");
          if (opts.includes("Revenue")) await selects.nth(1).selectOption("Revenue");
        }
        const aggregate = last.locator("[data-aggregate]");
        if (await aggregate.count()) await aggregate.selectOption("sum");
        await last.locator("[data-geo-canvas] canvas").waitFor({ timeout: 20000 });
      }
      await last.locator("[data-geo-pin]").waitFor({ timeout: 20000 });
    });
    await page.locator(".turn-enter").first().locator("[data-geo-pin]").click();
    await pinDialog({});
  }
  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page.waitForURL("**/dashboard", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelectorAll("[data-dashboard-card]").length >= 4, null, { timeout: 15000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Computing"), null, { timeout: 20000 });
  await sleep(500);
  if (await page.locator("[data-remove-stale-cards]").count()) {
    await page.locator("[data-remove-stale-cards]").click();
    await sleep(400);
  }
  await page.waitForFunction((n) => document.querySelectorAll("[data-dashboard-card]").length === n, includeGeo ? 5 : 4, { timeout: 10000 });
  if (includeGeo) {
    const geo = card("Revenue by country");
    await geo.locator("[data-aggregate]").selectOption("sum");
    await geo.locator("[data-geo-canvas] canvas").waitFor({ timeout: 25000 });
    await sleep(300);
    counts.geoRendered += 1;
  }
}

async function sampleMetrics() {
  const perf = await cdp.send("Performance.getMetrics");
  const map = Object.fromEntries(perf.metrics.map((m) => [m.name, m.value]));
  const dom = await page.evaluate(() => {
    const i = window.__inst;
    return {
      inst: i ? {
        activeListenersApprox: i.listenerAdds - i.listenerRemoves,
        listenerAdds: i.listenerAdds,
        listenerRemoves: i.listenerRemoves,
        activeObservers: i.activeObservers.size,
        observerObserves: i.observerObserves,
        observerDisconnects: i.observerDisconnects,
        activeObjectUrls: i.activeObjectUrls.size,
        objectUrlsCreated: i.objectUrlsCreated,
        objectUrlsRevoked: i.objectUrlsRevoked,
        activeWorkers: i.activeWorkers.size,
        workersCreated: i.workersCreated,
        workersTerminated: i.workersTerminated,
      } : null,
      jsHeapUsedMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
      jsHeapTotalMB: performance.memory ? performance.memory.totalJSHeapSize / 1048576 : null,
      canvases: document.querySelectorAll("[data-dashboard-card] canvas").length,
      cards: document.querySelectorAll("[data-dashboard-card]").length,
    };
  });
  return {
    atSec: Math.round((Date.now() - started) / 1000),
    jsHeapUsedMB: Math.round((dom.jsHeapUsedMB ?? map.JSHeapUsedSize / 1048576) * 10) / 10,
    cdpJSHeapUsedMB: Math.round((map.JSHeapUsedSize / 1048576) * 10) / 10,
    nodes: map.Nodes,
    cdpEventListeners: map.JSEventListeners,
    ...dom,
  };
}

async function exportConfig() {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 10000 }),
    page.getByRole("button", { name: "Export config" }).click(),
  ]);
  const p = await download.path();
  if (p) fs.unlinkSync(p);
  else { try { fs.unlinkSync(await download.createReadStream().then(() => "")); } catch { /* ignore */ } }
  counts.configExports += 1;
}
async function exportImage() {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 20000 }),
    page.locator("[data-export-dashboard-image]").click(),
  ]);
  const p = await download.path();
  if (p) fs.unlinkSync(p);
  counts.imageExports += 1;
}

const started = Date.now();
const checkpoints = [];
let lastReplace = Date.now();
let datasetIndex = 0;
let pendingReplacement = false;
try {
  await page.goto(BASE + "/app", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !document.querySelector('[role="status"]'), null, { timeout: 10000 });
  await uploadAndPin(csvA, "Lifecycle Stress");
  lastReplace = Date.now();
  checkpoints.push(await sampleMetrics());

  let loop = 0;
  while (Date.now() - started < DURATION_MS) {
    loop += 1;
    counts.cycles += 1;

    if (Date.now() - lastReplace >= REPLACE_INTERVAL_MS) {
      pendingReplacement = true;
    }
    if (pendingReplacement) {
      try {
        await page.getByRole("link", { name: "Back to analyst" }).click();
        await page.waitForURL("**/app", { timeout: 10000 });
        await sleep(300);
        const resetUpload = page.getByRole("button", { name: "Upload a different file" });
        if (await resetUpload.count()) await resetUpload.click();
        datasetIndex += 1;
        const nextFile = datasetIndex % 2 === 0 ? csvA : csvB;
        await uploadAndPin(nextFile, null, false);
        counts.datasetReplacements += 1;
        lastReplace = Date.now();
        checkpoints.push(await sampleMetrics());
      } catch (error) {
        console.log("[replace debug]", errorSamples.slice(-1));
        opError("replace", error);
        try {
          await page.goto(BASE + "/dashboard", { waitUntil: "domcontentloaded" });
        } catch { /* ignore */ }
      }
      pendingReplacement = false;
      continue;
    }

    // Filter add + reset + cross-filter click + recalculation.
    try {
      if ((await page.locator("[data-dashboard-card]").count()) >= 5) {
        const cat = card("Category revenue");
        const canvas = cat.locator("canvas").first();
        await canvas.scrollIntoViewIfNeeded();
        await sleep(150);
        for (const frac of [0.36, 0.42, 0.5, 0.72]) {
          const box = await canvas.boundingBox();
          if (!box) break;
          counts.crossFilterClicks += 1;
          await page.mouse.click(box.x + box.width * frac, box.y + box.height * 0.5);
          await sleep(240);
          const notices = await page.locator('[role="status"]').allInnerTexts();
          if (notices.some((x) => x.includes("Filter applied"))) { counts.crossFilterApplied += 1; break; }
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        let reset = page.getByRole("button", { name: "Reset filters" });
        if (await reset.isEnabled()) { await reset.click(); await sleep(140); counts.filterResets += 1; }
        await page.locator("[data-filter-column]").selectOption("Product Category");
        await page.locator("[data-filter-values]").selectOption(["Electronics"]);
        await page.locator("[data-filter-add]").click();
        await sleep(180);
        counts.filterAdds += 1;
        reset = page.getByRole("button", { name: "Reset filters" });
        if (await reset.isEnabled()) {
          await reset.click();
          await sleep(150);
          counts.filterResets += 1;
        }
      }
    } catch (error) { opError("filter/crossfilter", error); }

    // Chart switching on the category card.
    try {
      const cat = card("Category revenue");
      const select = cat.locator('select[aria-label="Chart type"]').first();
      if (await select.count()) {
        for (const type of ["line", "area", "bar", "pie", "bar"]) {
          await select.selectOption(type);
          await sleep(100);
          counts.chartSwitches += 1;
        }
      }
    } catch (error) { opError("chart-switch", error); }

    // Geographic table/choropleth switching re-registers the map renderer on demand.
    if (loop % 2 === 0) {
      try {
        const geoCardLoc = page.locator("[data-dashboard-card]").filter({ has: page.locator("h3", { hasText: /^Revenue by country$/ }) }).first();
        if (await geoCardLoc.count()) {
          const aggregate = geoCardLoc.locator("[data-aggregate]").first();
          if (await aggregate.count()) {
            await aggregate.selectOption("mean");
            await sleep(100);
            await aggregate.selectOption("sum");
            await geoCardLoc.locator("[data-geo-canvas] canvas").waitFor({ timeout: 8000 });
            await sleep(80);
            counts.geoTableSwitches += 2;
            counts.geoRendered += 1;
          }
        }
      } catch (error) { opError("geo-switch", error); }
    }

    // Dashboard duplicate/create + delete every 10 cycles.
    if (loop % 10 === 0) {
      try {
        await page.getByRole("button", { name: "Duplicate", exact: true }).click();
        await sleep(350);
        counts.dashboardDuplicates += 1;
        await page.getByRole("button", { name: "Delete", exact: true }).click();
        await page.locator('[role="dialog"]').getByRole("button", { name: "Delete", exact: true }).click();
        await sleep(350);
        counts.dashboardDeletes += 1;
      } catch (error) { opError("dashboard-cycle", error); }
    }

    // Export operations every 20/40 cycles.
    if (loop % 20 === 0) {
      try { await exportConfig(); } catch (error) { opError("config-export", error); }
    }
    if (loop % 40 === 0) {
      try { await exportImage(); } catch (error) { opError("image-export", error); }
    }

    // Theme and language switching.
    if (loop % 25 === 0) {
      try {
        await page.getByRole("button", { name: /Switch to (dark|light) mode/i }).first().click();
        await sleep(150);
        counts.themeToggles += 1;
      } catch (error) { opError("theme", error); }
    }
    if (loop % 50 === 0) {
      try {
        const languageSelect = page.locator("select").filter({ has: page.locator('option[value="hi"]') }).first();
        if (await languageSelect.count()) {
          await languageSelect.selectOption("hi");
          await sleep(200);
          await languageSelect.selectOption("en");
          await sleep(200);
          counts.languageSwitches += 2;
        }
      } catch (error) { opError("language", error); }
    }

    if (loop % 2 === 0) checkpoints.push(await sampleMetrics());
    if (SMOKE) console.log(`[smoke] t=${Math.round((Date.now() - started) / 1000)}s loop=${loop} ops=${JSON.stringify(counts)}`);
    await sleep(80);
  }
  // Ensure theme ends light and close browser cleanly.
  checkpoints.push(await sampleMetrics());
  const result = {
    meta: {
      smoke: SMOKE,
      durationMs: Date.now() - started,
      durationSec: Math.round((Date.now() - started) / 1000),
      requestedMinutes: DURATION_MS / 60000,
      replacementIntervalSec: REPLACE_INTERVAL_MS / 1000,
      browserVersion: browser.version(),
      node: process.version,
      date: new Date().toISOString(),
      mode: PRODUCTION ? "production-build (vite preview, no HMR)" : "vite dev server",
      servedDirectory: PRODUCTION ? "dist" : "source (vite dev)",
      testedCommit,
      testedWorkingTree,
      methodology: "Real Chrome via Playwright against the " + (PRODUCTION ? "production build served by Vite preview (HMR disabled)" : "Vite dev server") + " with mocked /api/* LLM routes and real local DuckDB-WASM/Pyodide CDN assets; counters instrument addEventListener/removeEventListener, ResizeObserver, URL.createObjectURL/revokeObjectURL and Worker via an init script; JS heap from performance.memory and CDP Performance.getMetrics; active listeners are approximated as adds minus removes.",
    },
    counts,
    errorSamples,
    checkpoints,
    consoleErrorCount: consoleErrors.length,
    consoleErrors: consoleErrors.slice(0, 20),
    externalHosts: [...externalHosts],
    apiRequests: apiRequests.length,
  };
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
  const first = checkpoints[0];
  const last = checkpoints[checkpoints.length - 1];
  console.log("LIFECYCLE SUMMARY", JSON.stringify({
    durationSec: result.meta.durationSec,
    counts,
    checkpoints: checkpoints.length,
    first: { heap: first?.jsHeapUsedMB, nodes: first?.nodes, listeners: first?.cdpEventListeners, observers: first?.inst?.activeObservers, objectUrls: first?.inst?.activeObjectUrls, workers: first?.inst?.activeWorkers, canvases: first?.canvases },
    last: { heap: last?.jsHeapUsedMB, nodes: last?.nodes, listeners: last?.cdpEventListeners, observers: last?.inst?.activeObservers, objectUrls: last?.inst?.activeObjectUrls, workers: last?.inst?.activeWorkers, canvases: last?.canvases },
    consoleErrors: consoleErrors.length,
    operationErrors: counts.operationErrors,
    errorSamples: errorSamples.slice(0, 5),
    externalHosts: [...externalHosts],
  }));
  if (consoleErrors.length > 0 || counts.operationErrors > Math.max(5, counts.cycles * 0.05)) process.exitCode = 1;
} catch (error) {
  console.error("LIFECYCLE FAILED", error);
  fs.writeFileSync(outFile, JSON.stringify({ fatal: String(error?.stack ?? error), counts, checkpoints, consoleErrors, externalHosts: [...externalHosts] }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
  if (PRODUCTION) {
    await new Promise((resolve) => server.httpServer.close(() => resolve()));
  } else {
    await server.close();
  }
}
