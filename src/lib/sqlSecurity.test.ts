import { describe, it, expect } from "vitest";
import { validateSql, MAX_RESULT_ROWS } from "./sqlValidator";
import type { ParsedCsv } from "./csv";

const csv: ParsedCsv = {
  fileName: "x.csv",
  totalRows: 0,
  warnings: [],
  rows: [],
  columns: [
    { name: "région", type: "string" },
    { name: "revenue", type: "number" },
    { name: "order date", type: "date" },
  ],
};

describe("validateSql — Unicode and quoted identifiers", () => {
  it("allows an unquoted Unicode column name", () => {
    const r = validateSql("SELECT région, SUM(revenue) AS total FROM data GROUP BY région", csv);
    expect(r.valid).toBe(true);
  });

  it("allows a double-quoted column name containing a space", () => {
    const r = validateSql('SELECT "order date", revenue FROM data', csv);
    expect(r.valid).toBe(true);
  });

  it("allows qualified columns on the approved table", () => {
    const r = validateSql("SELECT data.région FROM data", csv);
    expect(r.valid).toBe(true);
  });

  it("rejects a quoted identifier not present in the dataset", () => {
    const r = validateSql('SELECT "secret column" FROM data', csv);
    expect(r.valid).toBe(false);
  });
});

describe("validateSql — isolation controls", () => {
  it("blocks external file-reading functions", () => {
    expect(validateSql("SELECT * FROM read_csv('/etc/passwd')", csv).valid).toBe(false);
    expect(validateSql("SELECT * FROM read_parquet('x.parquet')", csv).valid).toBe(false);
    expect(validateSql("SELECT getenv('HOME') AS x FROM data", csv).valid).toBe(false);
  });

  it("blocks system catalog / schema-qualified references", () => {
    expect(validateSql("SELECT * FROM information_schema.tables", csv).valid).toBe(false);
    expect(validateSql("SELECT * FROM duckdb_settings()", csv).valid).toBe(false);
  });

  it("blocks joins against unauthorized tables", () => {
    expect(validateSql("SELECT * FROM data JOIN users ON data.revenue = users.id", csv).valid).toBe(false);
  });

  it("caps an oversized numeric LIMIT at the row cap", () => {
    const r = validateSql("SELECT * FROM data LIMIT 999999", csv);
    expect(r.valid).toBe(true);
    expect(r.sql).toBe(`SELECT * FROM data LIMIT ${MAX_RESULT_ROWS}`);
  });

  it("rejects a non-numeric LIMIT expression", () => {
    const r = validateSql("SELECT * FROM data LIMIT (SELECT 1)", csv);
    expect(r.valid).toBe(false);
  });
});
