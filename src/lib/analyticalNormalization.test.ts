import { describe, expect, it } from "vitest";
import type { ParsedCsv } from "./csv";
import {
  isGeographicDimensionColumn,
  isGroupedQuery,
  normalizeGroupedResult,
  normalizeGroupedSql,
  normalizedDimensionDisplay,
  normalizedDimensionKey,
  normalizedSqlColumn,
} from "./analyticalNormalization";
import { validateSql } from "./sqlValidator";

const csv: ParsedCsv = {
  fileName: "cities.csv",
  totalRows: 6,
  warnings: [],
  columns: [
    { name: "region", type: "string" },
    { name: "revenue", type: "number" },
  ],
  rows: [
    { region: "Pune", revenue: "100" },
    { region: "PUNE", revenue: "200" },
    { region: "bangalore", revenue: "300" },
    { region: "Bangalore", revenue: "400" },
    { region: "Delhi", revenue: "500" },
    { region: "", revenue: "600" },
  ],
};

describe("shared geographic analytical normalization", () => {
  it("identifies geographic dimensions and normalizes keys/display labels", () => {
    expect(isGeographicDimensionColumn("region")).toBe(true);
    expect(isGeographicDimensionColumn("State")).toBe(true);
    expect(isGeographicDimensionColumn("product")).toBe(false);
    expect(normalizedDimensionKey("region", "  PUNE  ")).toBe("pune");
    expect(normalizedDimensionKey("product", "  PUNE  ")).toBe("  PUNE  ");
    expect(normalizedDimensionDisplay("BANGALORE")).toBe("Bangalore");
    expect(normalizedDimensionDisplay("new delhi")).toBe("New Delhi");
    expect(normalizedSqlColumn("region")).toContain('UPPER(SUBSTR(TRIM("region"), 1, 1))');
  });

  it("rewrites provider SQL grouping to normalized geographic groups", () => {
    const input =
      "SELECT region, SUM(revenue) AS total_revenue FROM data WHERE region IS NOT NULL AND region <> '' GROUP BY region ORDER BY total_revenue DESC";
    const result = normalizeGroupedSql(input, csv);
    expect(result.changed).toBe(true);
    expect(result.normalizedDimensions).toEqual(["region"]);
    expect(result.sql).toContain(normalizedSqlColumn("region"));
    expect(result.sql).toContain('AS "region"');
    expect(result.sql).not.toContain("INITCAP");
    expect(result.sql.match(/UPPER\(SUBSTR\(TRIM/g)).toHaveLength(2);
    expect(validateSql(result.sql, csv).valid).toBe(true);
  });

  it("handles quoted columns, aliases and positional GROUP BY", () => {
    const input =
      'SELECT "region" AS "Region", SUM("revenue") AS "total_revenue" FROM data GROUP BY 1';
    const result = normalizeGroupedSql(input, csv);
    expect(result.changed).toBe(true);
    expect(result.sql).toContain('AS "Region"');
    expect(result.sql).toContain("GROUP BY 1");
    expect(result.sql).toContain(normalizedSqlColumn("region"));
    expect(validateSql(result.sql, csv).valid).toBe(true);
  });

  it("does not rewrite raw distinct/list or non-grouped queries", () => {
    const distinct = "SELECT DISTINCT region FROM data ORDER BY region NULLS FIRST";
    expect(normalizeGroupedSql(distinct, csv)).toMatchObject({ sql: distinct, changed: false });
    const raw = "SELECT region, revenue FROM data WHERE region IS NOT NULL";
    expect(normalizeGroupedSql(raw, csv)).toMatchObject({ sql: raw, changed: false });
    expect(isGroupedQuery(distinct, "sql")).toBe(false);
    expect(isGroupedQuery("SELECT region, SUM(revenue) FROM data GROUP BY region", "sql")).toBe(true);
    expect(isGroupedQuery("result = df.groupby('region')['revenue'].sum()", "python")).toBe(true);
  });

  it("merges provider additive results and preserves raw values", () => {
    const result = {
      columns: ["region", "total_revenue"],
      rows: [
        { region: "Pune", total_revenue: 100 },
        { region: "PUNE", total_revenue: 200 },
        { region: "bangalore", total_revenue: 300 },
        { region: "Bangalore", total_revenue: 400 },
      ],
    };
    const normalized = normalizeGroupedResult(result, csv, {
      engine: "sql",
      code: "SELECT region, SUM(revenue) AS total_revenue FROM data GROUP BY region",
    });
    expect(normalized.changed).toBe(true);
    expect(normalized.mergedGroups).toBe(2);
    expect(normalized.result.rows).toEqual([
      { region: "Pune", total_revenue: 300 },
      { region: "Bangalore", total_revenue: 700 },
    ]);
    // Original parsed rows are never mutated.
    expect(csv.rows[0].region).toBe("Pune");
    expect(csv.rows[1].region).toBe("PUNE");
  });

  it("merges Python grouped additive results using normalized labels", () => {
    const result = {
      columns: ["region", "revenue"],
      rows: [
        { region: "PUNE", revenue: 10.5 },
        { region: "Pune", revenue: 20.25 },
      ],
    };
    const normalized = normalizeGroupedResult(result, csv, {
      engine: "python",
      code: "result = df.groupby('region', as_index=False)['revenue'].sum()",
    });
    expect(normalized.result.rows).toEqual([{ region: "Pune", revenue: 30.75 }]);
  });

  it("refuses to merge non-additive provider measures", () => {
    const result = {
      columns: ["region", "avg_revenue"],
      rows: [
        { region: "Pune", avg_revenue: 100 },
        { region: "PUNE", avg_revenue: 200 },
      ],
    };
    const normalized = normalizeGroupedResult(result, csv, {
      engine: "sql",
      code: "SELECT region, AVG(revenue) AS avg_revenue FROM data GROUP BY region",
    });
    expect(normalized.changed).toBe(false);
    expect(normalized.result).toBe(result);
  });

  it("refuses to merge distinct counts, ratios and percentages", () => {
    const cases = [
      {
        column: "total_customers",
        code: "SELECT region, COUNT(DISTINCT customer) AS total_customers FROM data GROUP BY region",
      },
      {
        column: "revenue_per_order",
        code: "SELECT region, SUM(revenue) / COUNT(orders) AS revenue_per_order FROM data GROUP BY region",
      },
      {
        column: "revenue_share",
        code: "SELECT region, SUM(revenue) * 100.0 / (SELECT SUM(revenue) FROM data) AS revenue_share FROM data GROUP BY region",
      },
      {
        column: "total_margin",
        code: "SELECT region, AVG(margin) AS total_margin FROM data GROUP BY region",
      },
    ];
    for (const item of cases) {
      const result = {
        columns: ["region", item.column],
        rows: [
          { region: "Pune", [item.column]: 10 },
          { region: "PUNE", [item.column]: 20 },
        ],
      };
      const normalized = normalizeGroupedResult(result, csv, { engine: "sql", code: item.code });
      expect(normalized.changed).toBe(false);
      expect(normalized.result).toBe(result);
    }
  });

  it("does not merge Python averages or distinct counts", () => {
    for (const code of [
      "result = df.groupby('region')['revenue'].agg('mean')",
      "result = df.groupby('region')['revenue'].agg({'revenue': 'mean'})",
      "result = df.groupby('region')['customer'].nunique()",
    ]) {
      const result = {
        columns: ["region", "revenue"],
        rows: [
          { region: "Pune", revenue: 10 },
          { region: "PUNE", revenue: 20 },
        ],
      };
      expect(normalizeGroupedResult(result, csv, { engine: "python", code }).changed).toBe(false);
    }
  });
});
