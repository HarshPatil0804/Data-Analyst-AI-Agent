import { createRequire } from "node:module";
import { createServer } from "vite";
import fs from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(new URL("../../tmp/c-qa/package.json", import.meta.url))("playwright");
const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const axePath = path.join(root, "tmp/c-qa/node_modules/axe-core/axe.min.js");
const results = { meta: { date: new Date().toISOString() } };
const server = await createServer({
  root,
  optimizeDeps: { include: ["pyodide", "@duckdb/duckdb-wasm"] },
  server: { host: "127.0.0.1", port: 5204, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await context.newPage();
await context.route("**/*", (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (url.pathname.startsWith("/api/")) {
    if (url.pathname === "/api/generate-query") {
      return route.fulfill({ json: { engine: "sql", code: 'SELECT SUM("Revenue") AS "Revenue" FROM data', explanation: "Mock explanation", chart: { type: "kpi", title: "Total revenue" }, provider: "groq" } });
    }
    if (url.pathname === "/api/generate-answer-summary") return route.fulfill({ json: { summary: "Mock caption", provider: "groq" } });
    return route.fulfill({ json: { narrative: "Mock", provider: "groq" } });
  }
  if (url.hostname === "127.0.0.1") return route.continue();
  if (url.hostname === "cdn.jsdelivr.net") return route.continue();
  return route.abort();
});

async function runAxe(label) {
  await page.addScriptTag({ path: axePath }).catch(() => {});
  const violations = await page.evaluate(async () => {
    if (!window.axe) return [{ id: "axe-missing", impact: "unknown", nodes: 0, targets: [] }];
    const out = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa"] });
    return out.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => n.target.join(" ")), details: v.nodes.slice(0, 3).map((n) => ({ html: n.html.slice(0, 300), summary: n.failureSummary })) }));
  });
  results[label] = { violations };
}

try {
  await page.goto("http://127.0.0.1:5204/", { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('[role="status"][aria-label="Loading"]'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
  await runAxe("landing");
  results.landingMobile = await page.evaluate(() => {
    const before = { width: window.innerWidth, scrollWidth: document.documentElement.scrollWidth };
    return before;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  results.landingMobile390 = await page.evaluate(() => ({ innerWidth: 390, scrollWidth: document.documentElement.scrollWidth }));
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("http://127.0.0.1:5204/app", { waitUntil: "domcontentloaded" });
  await page.locator('input[type="file"]').first().setInputFiles(path.join(root, "tmp/e-sales.csv"));
  await page.waitForFunction(() => document.body.innerText.includes("e-sales.csv") && /\d[\d,]* rows/.test(document.body.innerText), null, { timeout: 45000 });
  const consent = page.getByRole("button", { name: "I understand, continue" });
  if (await consent.count()) await consent.click();
  await page.waitForFunction(() => {
    const input = document.querySelector('input[placeholder^="Ask a question"]');
    return input && !input.disabled && !document.body.innerText.includes("Loading table into DuckDB");
  }, null, { timeout: 45000 });
  await runAxe("analyst");
  // Pin dialog focus + Escape + axe check while open.
  await page.locator('input[placeholder^="Ask a question"]').fill("total revenue");
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(() => {
    const last = document.querySelector(".turn-enter");
    return last && !last.querySelector(".thinking-dot") && Boolean(last.querySelector('.clay-accent, button[title="Pin to Dashboard"]'));
  }, null, { timeout: 30000 });
  await page.locator(".turn-enter").first().locator('button[title="Pin to Dashboard"]').click();
  await page.locator('[role="dialog"]').waitFor({ timeout: 10000 });
  await page.waitForTimeout(150);
  results.pinDialogFocus = await page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return {
      ariaModal: dialog?.getAttribute("aria-modal"),
      labelledBy: dialog?.getAttribute("aria-labelledby"),
      focusInside: Boolean(dialog && document.activeElement && dialog.contains(document.activeElement)),
      activeElement: document.activeElement?.tagName + ":" + (document.activeElement?.textContent || "").trim().slice(0, 30),
    };
  });
  await runAxe("pinDialog");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  results.pinDialogEscapeCloses = (await page.locator('[role="dialog"]').count()) === 0;
  results.analystMobile390 = await page.evaluate(() => {
    return { innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  results.analystMobile390Checked = await page.evaluate(() => ({ innerWidth: 390, scrollWidth: document.documentElement.scrollWidth }));
  for (const key of ["landing", "analyst", "pinDialog"]) {
    assert.equal(results[key]?.violations?.length ?? -1, 0, `${key} axe violations`);
  }
  assert.equal(results.pinDialogFocus.focusInside, true, "pin dialog focus is inside");
  assert.equal(results.pinDialogEscapeCloses, true, "Escape closes pin dialog");
  assert.ok(results.landingMobile390.scrollWidth <= 390, "landing mobile overflow");
  assert.ok(results.analystMobile390Checked.scrollWidth <= 390, "analyst mobile overflow");
  fs.writeFileSync(path.join(root, "tmp/g-a11y-pages-results.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  results.error = String(error?.stack ?? error);
  fs.writeFileSync(path.join(root, "tmp/g-a11y-pages-results.json"), JSON.stringify(results, null, 2));
  console.error("A11Y PAGES FAILED", error);
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
