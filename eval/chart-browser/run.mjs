import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
import { createServer } from "vite";
import fs from "node:fs";
const server = await createServer({
  optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
  server: { host: "127.0.0.1", port: 5197, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  console.log(browser.version());
  const errors = [],
    external = new Set();
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 160));
  });
  await page.context().route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.startsWith("/api/")) return r.fulfill({ json: {} });
    if (url.hostname === "127.0.0.1") return r.continue();
    external.add(url.hostname);
    if (url.hostname === "cdn.jsdelivr.net" && r.request().method() === "GET") return r.continue();
    return r.abort();
  });
  page.setDefaultTimeout(10000);
  await page.goto("http://127.0.0.1:5197/eval/chart-browser/");
  await page.waitForFunction(() => window.types);
  if (process.argv.includes("geo")) {
    const { verifyGeo } = await import("./geo.mjs");
    await verifyGeo(page);
    assert.equal(external.size, 0);
  } else if (process.argv.includes("engines")) {
    const results = await Promise.race([
      page.evaluate(() => window.engines()),
      new Promise((res) => {
        setTimeout(() => res("timeout"), 140000).unref();
      }),
    ]);
    console.log(results);
    assert.deepEqual(results[0].rows, [{ s: 12, a: 3, neg: -12, d: "-12.35" }]);
    assert.deepEqual(results[1].rows, [{ s: 12, a: 3 }]);
  } else {
    const types = await page.evaluate(() => window.types);
    const draw = (type, n = 0) =>
      page.evaluate(
        async ([type, n]) => {
          const start = performance.now(),
            prev = document.querySelector("canvas");
          window.draw(type, n);
          while (performance.now() - start < 8000) {
            await new Promise(requestAnimationFrame);
            const c = document.querySelector("canvas");
            if (c && c !== prev && document.querySelector("[aria-busy=false]") && c.width && c.height) {
              const pixels = new Uint32Array(
                c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer
              );
              if (new Set(pixels).size > 10) return Math.round(performance.now() - start);
            }
          }
          return document.body.innerText.slice(-180);
        },
        [type, n]
      );
    for (const type of types) {
      const ms = await draw(type);
      console.log(type, ms);
      assert.equal(typeof ms, "number", type);
    }
    assert.equal(types.length, 28);
    assert.equal(external.size, 0);
    for (const label of ["PNG", "Download as CSV"]) {
      const [file] = await Promise.all([
        page.waitForEvent("download", { timeout: 5000 }),
        page.getByText(label, { exact: true }).first().click(),
      ]);
      const data = fs.readFileSync(await file.path());
      console.log(label, file.suggestedFilename(), data.length);
      if (label === "PNG") assert.equal(data.subarray(1, 4).toString(), "PNG");
      else assert.match(data.toString(), /2024-01-01/);
    }
    await draw("bar");
    const selector = page.getByRole("combobox", { name: "Chart type" });
    for (const type of ["line", "bar", "area", "pie", "table", "kpi", "histogram"]) {
      await selector.selectOption(type);
    }
    await page.locator('[aria-busy="false"] canvas').waitFor({ timeout: 5000 });
    assert.equal(await page.locator("canvas").count(), 1);
    assert.equal(await selector.inputValue(), "histogram");
    await page.locator("#voice button").first().click();
    assert.equal(await page.getByText("Voice input consent").count(), 1);
    await page.getByText("Cancel", { exact: true }).first().click({ timeout: 2000 });
    await page.locator("select").first().selectOption("hi");
    await page.waitForTimeout(300);
    assert.equal(await page.locator("option[value=bar]").innerText(), "बार");
    await page.click("#theme");
    for (const width of [768, 390]) {
      await page.setViewportSize({ width, height: 850 });
      for (const type of types) {
        const ms = await draw(type);
        assert.equal(typeof ms, "number", type);
      }
      assert.deepEqual(
        await page.evaluate(() => [document.documentElement.dataset.theme, document.body.scrollWidth]),
        ["dark", width]
      );
    }
    await page.evaluate(() => {
      for (const type of window.types) window.draw(type);
      window.draw("table");
    });
    await page.waitForTimeout(200);
    assert.equal(await page.locator("canvas").count(), 0);
    await page.evaluate(() => window.draw("kpi"));
    await page.waitForTimeout(200);
    assert.equal(await page.locator(".clay-accent").count(), 1);
    const session = await page.context().newCDPSession(page);
    async function heap() {
      await session.send("HeapProfiler.collectGarbage");
      return (await session.send("Runtime.getHeapUsage")).usedSize;
    }
    await draw("bar", 1000);
    const before = await heap(),
      times = [];
    for (let i = 0; i < 30; i++) {
      const elapsed = await draw(i % 2 ? "bar" : "line", 1000);
      assert.equal(typeof elapsed, "number");
      times.push(elapsed);
    }
    times.sort((a, b) => a - b);
    assert.equal(await page.locator("canvas").count(), 1);
    assert.equal(external.size, 0);
    console.log(
      "1000 rows",
      (times[14] + times[15]) / 2,
      before,
      await heap(),
      await page.locator("canvas").count()
    );
  }
  console.log("errors", errors.slice(0, 10), "external", [...external]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
