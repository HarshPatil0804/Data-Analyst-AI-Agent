import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { applyFilters, computeCardResult } from "./dashboardEngine";
import { MAX_RESULT_ROWS, validateSql } from "./sqlValidator";
import { createActiveDataset, buildDashboardCard, type PinData } from "./dashboardProvenance";
import { parseCsvFile, type ParsedCsv } from "./csv";
import type { ActiveDataset, DashboardFilter } from "./dashboardTypes";

const csv: ParsedCsv = {
  fileName: "sales.csv",
  columns: [
    { name: "date", type: "date" },
    { name: "region", type: "string" },
    { name: "product", type: "string" },
    { name: "units_sold", type: "number" },
    { name: "revenue", type: "number" },
    { name: "in_stock", type: "boolean" },
  ],
  rows: [],
  totalRows: 0,
  warnings: [],
};

describe("final cleanup regressions", () => {
  it("excludes the end date and later dates for an exclusive date filter end", () => {
    const rows = [
      { date: "2026-01-04", value: "1" },
      { date: "2026-01-05", value: "2" },
      { date: "2026-01-06", value: "3" },
    ];
    const columns = ["date", "value"];
    const base: DashboardFilter = {
      id: "date-range",
      kind: "date",
      column: "date",
      enabled: true,
      start: "2026-01-04",
      end: "2026-01-05",
      missing: "exclude",
    };
    expect(applyFilters(rows, columns, [base]).map((r) => r.date)).toEqual([
      "2026-01-04",
      "2026-01-05",
    ]);
    expect(
      applyFilters(rows, columns, [{ ...base, endInclusive: false }]).map((r) => r.date)
    ).toEqual(["2026-01-04"]);
  });

  it("handles min and max over large groups without spread-argument overflow", () => {
    const rowCount = 200_000;
    const rows = Array.from({ length: rowCount }, (_, i) => ({
      Category: "All",
      Value: String(i % 7),
    }));
    const dataset: ActiveDataset = createActiveDataset(
      {
        fileName: "large.csv",
        columns: [
          { name: "Category", type: "string" },
          { name: "Value", type: "number" },
        ],
        rows,
        totalRows: rows.length,
        warnings: [],
      },
      1,
      1000
    );
    const makeCard = (op: "min" | "max") => {
      const pin: PinData = {
        chart: { type: "kpi", title: op },
        result: { columns: ["value"], rows: [{ value: 0 }] },
        activeType: "kpi",
        metric: { op, column: "Value" },
        question: op,
        engine: "sql",
        code: "SELECT 1",
      };
      return buildDashboardCard({ pin, dataset, cardId: `large-${op}`, now: 1000 });
    };
    const minResult = computeCardResult(dataset, makeCard("min"), []);
    expect(minResult.status).toBe("ready");
    expect(minResult.result?.rows[0].value).toBe(0);
    const maxResult = computeCardResult(dataset, makeCard("max"), []);
    expect(maxResult.status).toBe("ready");
    expect(maxResult.result?.rows[0].value).toBe(6);
  });

  it("ignores LIMIT inside string literals and quoted identifiers", () => {
    const literal = validateSql("SELECT * FROM data WHERE region = 'LIMIT 999999'", csv);
    expect(literal.valid).toBe(true);
    expect(literal.sql).toBe(
      "SELECT * FROM data WHERE region = 'LIMIT 999999' LIMIT " + MAX_RESULT_ROWS
    );
    const word = validateSql("SELECT * FROM data WHERE region = 'no limit'", csv);
    expect(word.valid).toBe(true);
    expect(word.sql).toBe("SELECT * FROM data WHERE region = 'no limit' LIMIT " + MAX_RESULT_ROWS);

    const withLimitColumn: ParsedCsv = {
      ...csv,
      columns: [...csv.columns, { name: "limit", type: "number" }],
    };
    const quoted = validateSql('SELECT "limit" FROM data', withLimitColumn);
    expect(quoted.valid).toBe(true);
    expect(quoted.sql).toBe('SELECT "limit" FROM data LIMIT ' + MAX_RESULT_ROWS);

    const capped = validateSql("SELECT * FROM data LIMIT 100000", csv);
    expect(capped.valid).toBe(true);
    expect(capped.sql).toBe("SELECT * FROM data LIMIT " + MAX_RESULT_ROWS);
  });

  it("allows the read-only REPLACE string function while blocking statements", () => {
    const replaced = validateSql("SELECT REPLACE(region, 'N', 'X') AS r FROM data", csv);
    expect(replaced.valid).toBe(true);
    expect(replaced.sql).toBe(
      "SELECT REPLACE(region, 'N', 'X') AS r FROM data LIMIT " + MAX_RESULT_ROWS
    );
    const statement = validateSql("SELECT * FROM data; REPLACE INTO data VALUES (1)", csv);
    expect(statement.valid).toBe(false);
  });

  it("keeps the prepared synthetic replacements valid and demonstrative", async () => {
    const salesFile = new File(
      [readFileSync("sample-data/synthetic-sales-data.csv", "utf-8")],
      "synthetic-sales-data.csv",
      { type: "text/csv" }
    );
    const sales = await parseCsvFile(salesFile);
    expect(sales.warnings).toHaveLength(0);
    expect(sales.totalRows).toBe(1440);
    expect(sales.columns.map((c) => c.name)).toEqual([
      "date",
      "region",
      "product",
      "units_sold",
      "revenue",
      "in_stock",
    ]);
    const typeByName = Object.fromEntries(sales.columns.map((c) => [c.name, c.type]));
    expect(typeByName).toEqual({
      date: "date",
      region: "string",
      product: "string",
      units_sold: "number",
      revenue: "number",
      in_stock: "boolean",
    });
    expect(new Set(sales.rows.map((r) => r.region))).toEqual(
      new Set(["North", "South", "East", "West"])
    );
    expect(new Set(sales.rows.map((r) => r.product)).size).toBe(4);

    const clean = await parseCsvFile(
      new File([readFileSync("sample-data/synthetic-clean.csv", "utf-8")], "clean.csv", {
        type: "text/csv",
      })
    );
    expect(clean.warnings).toHaveLength(0);
    expect(clean.totalRows).toBe(8);

    const malformed = await parseCsvFile(
      new File(
        [readFileSync("sample-data/synthetic-malformed.csv", "utf-8")],
        "malformed.csv",
        { type: "text/csv" }
      )
    );
    expect(malformed.totalRows).toBe(5);
    expect(malformed.warnings.length).toBeGreaterThan(0);
  });

  it("does not use low-contrast light-theme error text classes", () => {
    for (const file of [
      "src/components/DataTable.tsx",
      "src/components/VoiceInputButton.tsx",
      "src/pages/DashboardPage.tsx",
    ]) {
      expect(readFileSync(file, "utf-8")).not.toMatch(/text-red-600/);
    }
  });
});
