// Loopback only, with isolated server-side credentials. No retries or redirects.
import assert from "node:assert/strict";

const mode = process.argv[2];
const providers = ["groq", "gemini", "mistral", "cerebras", "cohere"];
if (process.env.AUTHORIZED_ISOLATED_CHECK !== mode || ![...providers, "limits", "outage"].includes(mode)) {
  console.error("Refusing request. Set AUTHORIZED_ISOLATED_CHECK to the approved mode.");
  process.exit(2);
}
let count = 0;
async function post(port, payload, headers = {}) {
  count++;
  return fetch("http://127.0.0.1:" + port + "/api/generate-query", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(45000),
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });
}
async function hit(client, i) {
  const response = await post(mode === "outage" || i % 2 === 0 ? 3101 : 3102, {}, {
    "x-vercel-forwarded-for": "192.0.2." + client,
    "x-forwarded-for": "198.51.100." + (i + 1),
  });
  if (response.status === 429) {
    assert((await response.json()).error === "Too many requests. Please wait a moment and try again.");
  } else {
    assert.equal(response.status, 400);
    await response.body.cancel();
  }
  return response.status;
}
async function fill(client) {
  const start = Date.now();
  for (let i = 0; i < 21; i++) assert.equal(await hit(client, i), i < 20 ? 400 : 429);
  assert(Date.now() - start < 60000);
}
try {
  if (mode === "limits") {
    await fill(1);
    const start = Date.now();
    const burst = await Promise.all(Array.from({ length: 25 }, (_, i) => hit(2, i)));
    assert.equal(burst.filter(status => status === 429).length, 5);
    assert(Date.now() - start < 60000);
    await fill(3);
    await new Promise(resolve => setTimeout(resolve, 65000));
    assert.equal(await hit(3, 21), 400);
    await fill(4);
    await fill(5);
  } else if (mode === "outage") {
    await fill(6);
  } else {
    const response = await post(3101, {
      question: "Return total revenue with SQL SUM(revenue) only, without grouping.",
      schemaDescription: "table data(revenue DOUBLE)",
      provider: mode,
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert(result.provider === mode && result.engine === "sql" && typeof result.explanation === "string");
    // Accept a narrow checkable query. Never execute or print model output.
    assert(typeof result.code === "string" && /^select\s+sum\s*\(\s*(?:revenue|"revenue")\s*\)(?:\s+as\s+(?:\w+|"[\w ]+"))?\s+from\s+(?:data|"data")\s*;?$/i.test(result.code.trim()));
  }
  console.log("HTTP checks passed", mode, count, "requests. Complete independent log and result checks.");
} catch {
  console.error("FAIL", mode, count, "requests attempted. Check sanitized local diagnostics.");
  process.exitCode = 1;
}
