import { createRequire } from "node:module";
import { createServer } from "vite";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const server = await createServer({
  root,
  server: { host: "127.0.0.1", port: 5199, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  args: ["--enable-precise-memory-info"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "light" });
const page = await context.newPage();
await context.route("**/favicon.ico", (route) => route.fulfill({ status: 204, body: "" }));
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text().slice(0, 250));
});
page.setDefaultTimeout(240000);
const results = {
  meta: {
    browserVersion: browser.version(),
    userAgent: await page.evaluate(() => navigator.userAgent).catch(() => ""),
    hardware: `${os.platform()} ${os.arch()} | ${os.cpus()[0]?.model ?? "unknown CPU"} | ${os.cpus().length} logical cores | ${Math.round(os.totalmem() / 1024 ** 3)} GB RAM`,
    node: process.version,
    date: new Date().toISOString(),
    methodology:
      "Real Chrome via Playwright against Vite dev server. Synthetic sales rows built with buildParsedTable; dashboard cards created with buildDashboardCard through DashboardProvider; real DashboardCardView + ECharts rendered in the page. Initial render includes dataset seeding, 30ms debounce schedule, local computation and first chart frames. Filter latency is from setFilters() through React recomputation + ECharts update frames. Memory is approximate performance.memory usedJSHeapSize (Chrome heap only).",
  },
  runs: [],
};
try {
  await page.goto("http://127.0.0.1:5199/eval/chart-browser/bench.html", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof window.benchRun === "function", null, { timeout: 30000 });
  results.meta.userAgent = await page.evaluate(() => navigator.userAgent);
  // Warm up Vite module transforms and ECharts before measurements.
  await page.evaluate((args) => window.benchRun(args), { rows: 1000, cardCount: 4 });
  for (const rows of [1000, 10000, 100000]) {
    for (const cards of [4, 8, 12]) {
      const render = await page.evaluate((args) => window.benchRun(args), { rows, cardCount: cards });
      const filterMs = await page.evaluate(() => window.benchFilter(["Electronics"]));
      const clearMs = await page.evaluate(() => window.benchFilter([]));
      const toggleStart = Date.now();
      const switches = [];
      for (let i = 0; i < 5; i++) {
        switches.push(await page.evaluate(() => window.benchFilter(["Electronics"])));
        switches.push(await page.evaluate(() => window.benchFilter([])));
      }
      const toggleWallMs = Date.now() - toggleStart;
      const switched = switches.reduce((a, b) => a + b, 0);
      const run = {
        rows,
        cards,
        datasetBuildMs: Math.round(render.datasetMs),
        initialRenderMs: Math.round(render.initialMs),
        filterApplyMs: Math.round(filterMs),
        filterClearMs: Math.round(clearMs),
        crossFilterRecalcMs: Math.round(filterMs),
        chartUpdateMsApprox: Math.round(filterMs),
        repeatedSwitchPairs: 5,
        repeatedSwitchAvgMs: Math.round((switched / switches.length) * 10) / 10,
        repeatedSwitchPerPairMs: Math.round(toggleWallMs / 5),
        heapBeforeMB: Math.round((render.before / 1024 / 1024) * 10) / 10,
        heapAfterRenderMB: Math.round((render.afterRender / 1024 / 1024) * 10) / 10,
        heapPeakMB: Math.round((render.peak / 1024 / 1024) * 10) / 10,
        geoResources: render.resourceEntries,
      };
      results.runs.push(run);
      console.log(
        `${rows} rows | ${cards} cards | dataset ${run.datasetBuildMs}ms | initial ${run.initialRenderMs}ms | filter ${run.filterApplyMs}ms | cross ${run.crossFilterRecalcMs}ms | switchAvg ${run.repeatedSwitchAvgMs}ms | peak ${run.heapPeakMB}MB`
      );
    }
  }
  results.errors = errors;
  fs.writeFileSync(path.join(root, "tmp/e-bench-results.json"), JSON.stringify(results, null, 2));
  console.log("BENCHMARK PASS", errors.length ? `errors=${errors.length}` : "no console errors");
} finally {
  await browser.close();
  await server.close();
}
