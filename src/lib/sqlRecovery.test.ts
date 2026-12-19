import { describe, it, expect } from "vitest";
import type { ParsedCsv } from "./csv";
import { repairSqlConversion, describeActionableSqlError } from "./sqlRecovery";
import { validateSql } from "./sqlValidator";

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

describe("deterministic SQL recovery", () => {
  it("removes redundant CAST/TRY_CAST around an already-normalized numeric column", () => {
    for (const sql of [
      'SELECT region, SUM(CAST("revenue" AS DOUBLE)) FROM data GROUP BY region',
      'SELECT region, SUM(TRY_CAST(revenue AS DECIMAL(18,2))) FROM data GROUP BY region',
      'SELECT region, SUM("revenue"::DOUBLE) FROM data GROUP BY region',
    ]) {
      const repaired = repairSqlConversion(sql, csv, "Conversion Error: Could not convert string to DOUBLE");
      expect(repaired.repaired).toBe(true);
      expect(repaired.sql).toContain('SUM("revenue")');
      expect(repaired.sql).not.toMatch(/CAST|DOUBLE|DECIMAL/);
      const validated = validateSql(repaired.sql, csv);
      expect(validated.valid, validated.reason).toBe(true);
    }
  });

  it("does not touch unrelated SQL errors", () => {
    const sql = 'SELECT region, revenue FROM data WHERE missing_column = 1';
    const repaired = repairSqlConversion(sql, csv, 'Binder Error: Referenced column "missing_column" not found');
    expect(repaired.repaired).toBe(false);
    expect(repaired.sql).toBe(sql);
  });

  it("returns actionable errors with affected column and invalid counts", () => {
    const message = describeActionableSqlError(
      csv,
      'Conversion Error: Could not convert string "TBD" to DOUBLE (column revenue)'
    );
    expect(message).toContain("numeric conversion");
    expect(message).toContain('"revenue"');
    expect(message).toContain("invalid value(s)");
    expect(message).toContain("already NULL");
    expect(message).toMatch(/do not convert them to zero/i);
  });
});
