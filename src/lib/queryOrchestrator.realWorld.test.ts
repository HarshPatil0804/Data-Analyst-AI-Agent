import { describe, it, expect, vi } from "vitest";
import { runQueryWithRetries, MAX_ATTEMPTS, type OrchestratorDeps, type OrchestratorUpdate } from "./queryOrchestrator";
import type { ParsedCsv } from "./csv";
import type { QueryResult } from "./duckdb";
import { buildLocalPlan } from "./localAnalytics";
import { validatePythonCode } from "./pythonValidator";

const csv: ParsedCsv = {
  fileName: "x.csv",
  totalRows: 2,
  warnings: [],
  columns: [
    { name: "region", type: "string" },
    { name: "revenue", type: "number" },
  ],
  rows: [
    { region: "Delhi", revenue: "₹1,200.00" },
    { region: "Mumbai", revenue: "TBD" },
  ],
};

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const updates: T[] = [];
  for await (const update of gen) updates.push(update);
  return updates;
}

const deps: OrchestratorDeps = {
  generateQuery: vi.fn(),
  runSql: vi.fn(async (): Promise<QueryResult> => ({ columns: ["x"], rows: [{ x: 1 }] })),
  runPython: vi.fn(async (): Promise<QueryResult> => ({ columns: ["result"], rows: [{ result: 1 }] })),
  isDataFrameLoaded: () => true,
  loadDataFrame: vi.fn(async () => {}),
  computeStatsSummary: vi.fn(async () => ""),
  narrate: vi.fn(async () => ({ narrative: "ok", provider: "groq" as const })),
  buildMetaAnswer: vi.fn(() => "meta"),
};

describe("orchestrator local plans and recovery", () => {
  it("answers a geographic capability question locally without calling a provider", async () => {
    const generateQuery = vi.fn();
    const runSql = vi.fn();
    const updates = await collect(
      runQueryWithRetries(
        "Identify whether the region column contains geographic city names.",
        csv,
        [],
        {
          ...deps,
          generateQuery,
          runSql,
          planLocal: (q) => buildLocalPlan(csv, q, "en"),
        }
      )
    );
    expect(generateQuery).not.toHaveBeenCalled();
    expect(runSql).not.toHaveBeenCalled();
    const last = updates[updates.length - 1];
    expect(last.stage).toBe("done");
    expect(last.engine).toBe("meta");
    expect(last.origin).toBe("local");
    expect(last.narrative).toMatch(/geographic city names/i);
  });

  it("repairs a redundant CAST after a conversion error and succeeds on the same attempt", async () => {
    const generateQuery = vi.fn(async () => ({
      engine: "sql" as const,
      code: 'SELECT region, SUM(CAST("revenue" AS DOUBLE)) AS total FROM data GROUP BY region',
      provider: "groq" as const,
    }));
    const runSql = vi
      .fn()
      .mockRejectedValueOnce(new Error('Conversion Error: Could not convert string "TBD" to DOUBLE'))
      .mockResolvedValueOnce({ columns: ["region", "total"], rows: [{ region: "Delhi", total: 1200 }] });
    const updates = await collect(runQueryWithRetries("total revenue by region", csv, [], { ...deps, generateQuery, runSql }));
    expect(runSql).toHaveBeenCalledTimes(2);
    expect(generateQuery).toHaveBeenCalledTimes(1);
    expect(String(runSql.mock.calls[1][0])).not.toContain("CAST");
    const last = updates[updates.length - 1] as OrchestratorUpdate;
    expect(last.stage).toBe("done");
    expect(last.attemptsUsed).toBe(1);
  });

  it("returns actionable conversion errors after retries and includes invalid counts", async () => {
    const generateQuery = vi.fn(async () => ({
      engine: "sql" as const,
      code: 'SELECT SUM(CAST(revenue AS DOUBLE)) FROM data',
      provider: "groq" as const,
    }));
    const runSql = vi.fn(async () => {
      throw new Error('Conversion Error: Could not convert string "TBD" to DOUBLE (column revenue)');
    });
    const updates = await collect(runQueryWithRetries("total revenue", csv, [], { ...deps, generateQuery, runSql }));
    expect(generateQuery).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    const last = updates[updates.length - 1];
    expect(last.stage).toBe("error");
    expect(last.error).toContain("numeric conversion");
    expect(last.error).toContain("revenue");
    expect(last.error).toContain("invalid value(s)");
  });

  it("normalizes grouped provider SQL before execution and keeps provider attribution", async () => {
    const generateQuery = vi.fn(async () => ({
      engine: "sql" as const,
      code: "SELECT region, SUM(revenue) AS total_revenue FROM data WHERE region IS NOT NULL GROUP BY region ORDER BY total_revenue DESC",
      explanation: "provider explanation",
      chart: { type: "bar" as const, title: "Revenue by region", xAxis: "region", yAxis: "total_revenue" },
      provider: "groq" as const,
    }));
    const runSql = vi.fn(async (_sql: string): Promise<QueryResult> => ({
      columns: ["region", "total_revenue"],
      rows: [
        { region: "Pune", total_revenue: 300 },
        { region: "Bangalore", total_revenue: 700 },
      ],
    }));
    const updates = await collect(
      runQueryWithRetries(
        "क्षेत्र के अनुसार कुल राजस्व की गणना करें और बार चार्ट बनाएं।",
        csv,
        [],
        { ...deps, generateQuery, runSql }
      )
    );
    const sql = String(runSql.mock.calls[0][0]);
    expect(sql).toContain('UPPER(SUBSTR(TRIM("region"), 1, 1))');
    expect(sql).toContain('UPPER(SUBSTR(TRIM("region"), 1, 1))');
    expect(sql).not.toContain("GROUP BY region");
    const validating = updates.find((u) => u.stage === "validating");
    expect(validating?.chart?.type).toBe("bar");
    const last = updates[updates.length - 1];
    expect(last.stage).toBe("done");
    expect(last.result?.rows).toHaveLength(2);
    expect(last.origin).toBeUndefined();
  });

  it("normalizes grouped provider Python results for capitalization variants", async () => {
    const generateQuery = vi.fn(async () => ({
      engine: "python" as const,
      code: "result = df.groupby(df['region'].str.strip().str.lower())[['revenue']].sum().reset_index()",
      provider: "groq" as const,
    }));
    const runPython = vi.fn(async (): Promise<QueryResult> => ({
      columns: ["region", "revenue"],
      rows: [
        { region: "PUNE", revenue: 200 },
        { region: "Pune", revenue: 300 },
        { region: "Mumbai", revenue: 500 },
      ],
    }));
    const updates = await collect(
      runQueryWithRetries("regional revenue with Python", csv, [], {
        ...deps,
        generateQuery,
        runPython,
      })
    );
    const last = updates[updates.length - 1];
    expect(last.stage).toBe("done");
    expect(last.result?.rows).toEqual([
      { region: "Pune", revenue: 500 },
      { region: "Mumbai", revenue: 500 },
    ]);
  });

  it("keeps provider raw distinct queries unmerged", async () => {
    const generateQuery = vi.fn(async () => ({
      engine: "sql" as const,
      code: "SELECT DISTINCT region FROM data ORDER BY region NULLS FIRST",
      chart: { type: "none" as const, title: "Raw values" },
      provider: "groq" as const,
    }));
    const rawRows = [
      { region: null },
      { region: "PUNE" },
      { region: "Pune" },
      { region: "pune" },
    ];
    const runSql = vi.fn(async (_sql: string): Promise<QueryResult> => ({
      columns: ["region"],
      rows: rawRows,
    }));
    const updates = await collect(
      runQueryWithRetries("क्षेत्र स्तंभ के सभी अद्वितीय मान सूचीबद्ध करें।", csv, [], {
        ...deps,
        generateQuery,
        runSql,
      })
    );
    const sql = String(runSql.mock.calls[0][0]);
    expect(sql).toContain("SELECT DISTINCT region");
    expect(sql).not.toContain("UPPER(SUBSTR");
    const last = updates[updates.length - 1];
    expect(last.result?.rows).toEqual(rawRows);
  });

  it("plans validated Python IQR outlier detection on normalized numeric columns", async () => {
    const plan = await buildLocalPlan(csv, "Use Python to detect revenue and profit outliers using the IQR method.", "en");
    expect(plan?.engine).toBe("python");
    if (plan?.engine === "python") {
      expect(plan.code).toContain("quantile(0.25)");
      expect(plan.code).toContain("1.5 * _iqr");
      expect(plan.code).toContain("pd.to_numeric");
      expect(plan.code).toContain("result = pd.DataFrame");
      expect(validatePythonCode(plan.code).valid).toBe(true);
    }
  });
});
