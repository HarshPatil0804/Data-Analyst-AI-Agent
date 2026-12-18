import { createRequire } from "node:module";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const fixturePath = path.join(root, "tests/fixtures/real-world-sales.csv");
const BASE = "http://127.0.0.1:5205";
const server = await createServer({
  root,
  optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
  server: { host: "127.0.0.1", port: 5205, strictPort: true },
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

const rawSql =
  "SELECT region, SUM(revenue) AS total_revenue FROM data WHERE region IS NOT NULL AND region <> '' GROUP BY region ORDER BY total_revenue DESC";
const aliasedSql =
  "SELECT region AS \"Region\", SUM(revenue) AS total_revenue FROM data WHERE region IS NOT NULL AND region <> '' GROUP BY region ORDER BY total_revenue DESC";

function mockQuery(question) {
  const q = question.toLowerCase();
  const base = { engine: "sql", explanation: "Mock provider explanation", provider: "groq" };
  if (question.includes("अद्वितीय मान")) {
    return {
      ...base,
      code: "SELECT DISTINCT region FROM data ORDER BY region NULLS FIRST",
      chart: { type: "none", title: "Raw regions" },
    };
  }
  if (question.includes("कोरोप्लेथ")) {
    return {
      ...base,
      code: rawSql,
      chart: { type: "choropleth", xAxis: "region", yAxis: "total_revenue", title: "Revenue map" },
    };
  }
  if (q.includes("compare total revenue by region")) {
    return {
      ...base,
      code: rawSql,
      chart: { type: "bar", title: "Revenue by region", xAxis: "Region", yAxis: "Total Revenue" },
    };
  }
  if (question.includes("प्रदेशानुसार एकूण महसूल")) {
    return {
      ...base,
      code: aliasedSql,
      chart: {
        type: "bar",
        title: "प्रदेशानुसार महसूल",
        xAxis: "total_revenue",
        yAxis: "Region",
      },
    };
  }
  if (question.includes("क्षेत्र के अनुसार कुल राजस्व")) {
    return {
      ...base,
      code: rawSql,
      chart: { type: "bar", title: "राजस्व क्षेत्र के अनुसार", xAxis: "region", yAxis: "total_revenue" },
    };
  }
  return { ...base, code: "SELECT COUNT(*) AS n FROM data", chart: { type: "kpi", title: "Rows" } };
}

await context.route("**/*", (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.pathname.startsWith("/api/")) {
    const body = req.postData() ?? "";
    apiRequests.push({ path: url.pathname, body });
    let parsed = null;
    try {
      parsed = JSON.parse(body);
    } catch {
      parsed = null;
    }
    if (url.pathname === "/api/generate-query") return route.fulfill({ json: mockQuery(parsed?.question ?? "") });
    if (url.pathname === "/api/generate-answer-summary") {
      return route.fulfill({ json: { summary: "Mock provider caption.", provider: "groq" } });
    }
    if (url.pathname === "/api/generate-insights") {
      return route.fulfill({ json: { narrative: "Mock provider narrative.", provider: "groq" } });
    }
    return route.fulfill({ status: 500, json: { error: "live calls disabled" } });
  }
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
  externalHosts.add(url.hostname);
  if (url.hostname === "cdn.jsdelivr.net" && req.method() === "GET") return route.continue();
  return route.abort();
});
page.setDefaultTimeout(20000);

async function waitReady() {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[placeholder^="Ask a question"]');
    return Boolean(input) && !input.disabled && !document.body.innerText.includes("Loading table into DuckDB");
  });
}

async function ask(question, options = {}) {
  await waitReady();
  const before = await page.locator(".turn-enter").count();
  await page.locator('input[placeholder^="Ask a question"]').fill(question);
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction((n) => document.querySelectorAll(".turn-enter").length > n, before, {
    timeout: 10000,
  });
  const last = page.locator(".turn-enter").first();
  await page
    .waitForFunction(
      ({ fallback }) => {
        const el = document.querySelector(".turn-enter");
        if (!el || el.querySelector(".thinking-dot")) return false;
        const text = el.innerText;
        if (!/groq/i.test(text)) return false;
        if (fallback && !el.querySelector("[data-geo-fallback]")) return false;
        return true;
      },
      { fallback: Boolean(options.fallback) },
      { timeout: options.timeout ?? 60000 }
    )
    .catch(async () => {
      console.log("[debug]", question, (await last.innerText().catch(() => "")).slice(0, 1500));
      throw new Error("provider answer did not finish");
    });
  if (options.canvas) {
    await last.locator("canvas").first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(350);
  }
  const text = await last.innerText();
  const textContent = await last.textContent();
  console.log("[ask]", question, "=>", text.replace(/\s+/g, " ").slice(0, 240));
  return { last, text, textContent };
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

  const langSelect = page.locator('select:has(option[value="auto"])').first();

  // Hindi provider revenue-by-region bar: SQL rewritten, 7 normalized groups, chart renders.
  await langSelect.selectOption("hi");
  const hindi = await ask("क्षेत्र के अनुसार कुल राजस्व की गणना करें और बार चार्ट बनाएं।", { canvas: true });
  assert.equal(await hindi.last.locator("tbody tr").count(), 7);
  assert.match(hindi.text, /Pune/);
  assert.doesNotMatch(hindi.text, /needs different data|इस चार्ट के लिए अलग डेटा/i);
  assert.match(hindi.textContent ?? "", /UPPER\(SUBSTR\(TRIM/);
  assert.ok(await hindi.last.locator("canvas").first().isVisible());

  // Marathi provider bar with swapped axis hints and alias casing.
  await langSelect.selectOption("mr");
  const marathi = await ask("प्रदेशानुसार एकूण महसूल मोजा आणि बार चार्ट दाखवा.", { canvas: true });
  assert.equal(await marathi.last.locator("tbody tr").count(), 7);
  assert.match(marathi.text, /Pune/);
  assert.doesNotMatch(marathi.text, /needs different data|या चार्टसाठी वेगळा डेटा/i);
  assert.match(marathi.textContent ?? "", /UPPER\(SUBSTR\(TRIM/);
  assert.ok(await marathi.last.locator("canvas").first().isVisible());

  // English provider bar with case/spacing mismatched axis hints.
  await langSelect.selectOption("en");
  const english = await ask("Compare total revenue by region and display a bar chart.", { canvas: true });
  assert.equal(await english.last.locator("tbody tr").count(), 7);
  assert.match(english.text, /Pune/);
  assert.doesNotMatch(english.text, /needs different data/i);
  assert.ok(await english.last.locator("canvas").first().isVisible());

  // Raw DISTINCT output keeps original casing and null category.
  await langSelect.selectOption("hi");
  const raw = await ask("क्षेत्र स्तंभ के सभी अद्वितीय मान सूचीबद्ध करें।");
  assert.equal(await raw.last.locator("tbody tr").count(), 22);
  assert.match(raw.text, /PUNE/);
  assert.match(raw.text, /pune/);
  assert.doesNotMatch(raw.textContent ?? "", /UPPER\(SUBSTR/);

  // Choropleth with no built-in India geometry falls back to a bar chart and can reopen the map/import panel.
  const geo = await ask("शहर मूल्यों से राज्यवार राजस्व एकत्र करें और भारत कोरोप्लेथ मानचित्र दिखाएँ।", {
    canvas: true,
    fallback: true,
  });
  assert.equal(await geo.last.locator("[data-geo-fallback]").count(), 1);
  assert.doesNotMatch(geo.text, /needs different data|chart unavailable/i);
  assert.ok(await geo.last.locator("canvas").first().isVisible());
  const toggle = geo.last.locator("[data-geo-fallback] button");
  await toggle.click();
  await geo.last.locator("[data-map] input[type=file]").waitFor({ state: "attached", timeout: 30000 });
  assert.match(await geo.last.locator("[data-geo-fallback]").innerText(), /GeoJSON|boundary geometry|boundaries/i);
  await toggle.click();
  await page.waitForFunction(() => {
    const el = document.querySelector(".turn-enter");
    return Boolean(el) && !el.querySelector("[data-map]") && Boolean(el.querySelector("canvas"));
  });

  const queryRequests = apiRequests.filter((r) => r.path === "/api/generate-query");
  assert.equal(
    queryRequests.length,
    5,
    "all five provider-path turns should reach the mocked provider"
  );
  assert.equal(pageErrors.length, 0, "page errors: " + pageErrors.join(" | "));
  console.log(
    "[pass] Preview provider/bar/distinct/choropleth regression: 5 provider turns, rewritten SQL, 7 normalized groups, 22 raw values, fallback bar + map reopen, errors=0; external hosts:",
    [...externalHosts].join(",") || "none"
  );
} finally {
  await browser.close();
  await server.close();
}
