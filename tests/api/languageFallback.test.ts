import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../../api/generate-query.js";
import { callWithFallback } from "../../api/_providers/index.js";

const originalEnv = process.env;
const keys = ["GROQ_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "CEREBRAS_API_KEY", "COHERE_API_KEY"];

beforeEach(() => {
  process.env = { ...originalEnv };
  for (const key of keys) delete process.env[key];
});

afterEach(() => {
  process.env = originalEnv;
  vi.unstubAllGlobals();
});

describe("provider fallback and response language", () => {
  it("keeps the response-language instruction across provider fallback and attributes the actual provider", async () => {
    process.env.GROQ_API_KEY = "test-groq";
    process.env.GEMINI_API_KEY = "test-gemini";
    const calls: { url: string; body: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), body: String(init?.body ?? "") });
        if (String(url).includes("groq")) {
          return { ok: false, status: 429, text: async () => "rate limited" };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        engine: "sql",
                        code: "SELECT COUNT(*) AS count FROM data",
                        explanation: "Counts rows.",
                        chart: { type: "kpi", title: "Row count" },
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        };
      })
    );

    const req = new Request("http://localhost/api/generate-query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "How many rows are there?",
        schemaDescription: "Table name: data\nTotal rows: 10\nColumns:\n  - revenue (number)",
        provider: "groq",
        responseLanguage: "en",
      }),
    });
    const res = await handler(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.provider).toBe("gemini");
    expect(data.engine).toBe("sql");
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.body).toContain("RESPONSE LANGUAGE");
      expect(call.body).toContain("English (English)");
    }
  });

  it("honors an explicit response language even when the question is in another language", async () => {
    process.env.GROQ_API_KEY = "test-groq";
    let systemPrompt = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        systemPrompt = body.messages?.[0]?.content ?? "";
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: JSON.stringify({ engine: "meta" }) } }] }),
        };
      })
    );
    const req = new Request("http://localhost/api/generate-query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "¿Cuál es el total de ventas por región?",
        schemaDescription: "Table name: data\nTotal rows: 10\nColumns:\n  - revenue (number)",
        provider: "groq",
        responseLanguage: "en",
      }),
    });
    const res = await handler(req);
    expect(res.status).toBe(200);
    expect(systemPrompt).toContain("English (English)");
    expect(systemPrompt).not.toContain("Spanish (Español)");
  });

  it("rejects an unsupported response language before calling a provider", async () => {
    process.env.GROQ_API_KEY = "test-groq";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const req = new Request("http://localhost/api/generate-query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: "q",
        schemaDescription: "s",
        provider: "groq",
        responseLanguage: "xx",
      }),
    });
    const res = await handler(req);
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports all attempted providers when every configured provider fails", async () => {
    process.env.GROQ_API_KEY = "a";
    process.env.GEMINI_API_KEY = "b";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, text: async () => "down" })));
    const log = vi.fn();
    await expect(callWithFallback("groq", "system", "user", log)).rejects.toMatchObject({
      status: 429,
      message: expect.stringContaining("2 configured AI providers"),
    });
    expect(log).toHaveBeenCalledWith(
      "provider_attempt_failed",
      expect.objectContaining({ provider: "groq" })
    );
    expect(log).toHaveBeenCalledWith(
      "provider_attempt_failed",
      expect.objectContaining({ provider: "gemini" })
    );
  });
});
