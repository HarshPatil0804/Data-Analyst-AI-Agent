import { describe, it, expect, vi, afterEach } from "vitest";
import { generateQuery, generateInsight, generateAnswerSummary } from "./llm";

function mockJsonResponse(payload: unknown) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => "application/json" },
    json: async () => payload,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("outbound request contents (privacy)", () => {
  it("generateQuery sends only the documented fields", async () => {
    let sent: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent = JSON.parse(String(init?.body ?? "{}"));
        return mockJsonResponse({
          engine: "sql",
          code: "SELECT 1 FROM data",
          provider: "groq",
        });
      })
    );

    await generateQuery(
      "total revenue?",
      "Table name: data\nTotal rows: 2\nColumns:\n  - revenue (number)",
      null,
      [{ question: "q", engine: "sql", code: "SELECT 1", resultSummary: "x=1" }],
      "groq"
    );

    expect(Object.keys(sent).sort()).toEqual([
      "history",
      "previousAttempt",
      "provider",
      "question",
      "responseLanguage",
      "schemaDescription",
    ]);
    expect(JSON.stringify(sent)).not.toContain("North");
  });

  it("generateInsight sends only question, statsSummary and provider", async () => {
    let sent: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent = JSON.parse(String(init?.body ?? "{}"));
        return mockJsonResponse({ narrative: "ok", provider: "groq" });
      })
    );
    await generateInsight("summarize", "Total rows: 2\n- revenue: min=1", "groq");
    expect(Object.keys(sent).sort()).toEqual([
      "provider",
      "question",
      "responseLanguage",
      "statsSummary",
    ]);
  });

  it("generateAnswerSummary sends only question, resultSummary and provider", async () => {
    let sent: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent = JSON.parse(String(init?.body ?? "{}"));
        return mockJsonResponse({ summary: "ok", provider: "groq" });
      })
    );
    await generateAnswerSummary("q", "x=1", "groq");
    expect(Object.keys(sent).sort()).toEqual([
      "provider",
      "question",
      "responseLanguage",
      "resultSummary",
    ]);
  });

  it("rejects a model-generated chart with an unknown type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        mockJsonResponse({
          engine: "sql",
          code: "SELECT 1 AS x FROM data",
          chart: { type: "<script>", title: "x" },
          provider: "groq",
        })
      )
    );
    const result = await generateQuery("q", "schema");
    expect(result.chart).toBeNull();
  });
});
