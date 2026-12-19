import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { empty, denied } from "./isolation-results.mjs";

test("network and server failures never prove isolation", () => {
  for (const status of [0, 400, 401, 403, 500]) {
    const response = { status, error: {}, data: null };
    assert.equal(denied(response), status === 401 || status === 403);
    assert.equal(empty(response), false);
  }
  assert.equal(empty({ data: [] }), true);
  assert.equal(empty({ data: [{ id: 1 }] }), false);
});

test("external commands refuse missing authorization", () => {
  for (const file of ["supabase-isolation", "isolated-http"]) {
    const result = spawnSync(process.execPath, ["eval/security/" + file + ".mjs", "limits"], { env: {} });
    assert.equal(result.status, 2);
  }
});

test("offline HTTP probes enforce counts and reject provider substitution", () => {
  for (const mode of ["limits", "outage", "groq", "gemini", "mistral", "cerebras", "cohere", "wrong"]) {
    const mock = `
      const counts = {};
      globalThis.setTimeout = cb => { counts["192.0.2.3"] = 0; cb(); };
      globalThis.fetch = async (url, req) => {
        const ip = req.headers["x-vercel-forwarded-for"];
        if (!ip) return Response.json({
          provider: "${mode}", engine: "sql", code: "SELECT SUM(revenue) FROM data", explanation: "mock"
        });
        counts[ip] = (counts[ip] || 0) + 1;
        return counts[ip] > 20
          ? Response.json({ error: "Too many requests. Please wait a moment and try again." }, { status: 429 })
          : new Response("{}", { status: 400 });
      };
      await import("./eval/security/isolated-http.mjs");
    `;
    const arg = mode === "wrong" ? "groq" : mode;
    const result = spawnSync(process.execPath, ["--input-type=module", "-", arg], {
      input: mock, encoding: "utf8", env: { AUTHORIZED_ISOLATED_CHECK: arg },
    });
    assert.equal(result.status, mode === "wrong" ? 1 : 0);
    if (mode !== "wrong") {
      const expected = mode === "limits" ? 110 : mode === "outage" ? 21 : 1;
      assert.ok(result.stdout.includes(" " + expected + " requests"));
    }
  }
});
