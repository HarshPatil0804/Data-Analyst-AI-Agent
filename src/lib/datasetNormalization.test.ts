import { describe, it, expect } from "vitest";
import { parseCsvFile } from "./csv";
import { parseJsonFile } from "./json";
import { parseDataFile } from "./dataFile";
import { parseXlsxFile } from "./xlsx";
import * as XLSX from "xlsx";
import { toNormalizedDataset, toEngineCsv, toPythonPayload } from "./datasetNormalization";
import { resolveColumnNames } from "./csv";

describe("resolveColumnNames", () => {
  it("keeps Unicode names and trims whitespace", () => {
    const { names, warnings } = resolveColumnNames(["  région ", "売上", "Ωmega"]);
    expect(names).toEqual(["région", "売上", "Ωmega"]);
    expect(warnings).toHaveLength(0);
  });

  it("renames duplicate headers instead of silently dropping a column", () => {
    const { names, warnings } = resolveColumnNames(["region", "region", "REGION"]);
    expect(names).toEqual(["region", "region_2", "REGION_3"]);
    expect(warnings[0]).toMatch(/Duplicate column/i);
  });

  it("fills blank header cells with fallback names", () => {
    const { names, warnings } = resolveColumnNames(["a", "", "c"]);
    expect(names).toEqual(["a", "column_2", "c"]);
    expect(warnings.some((w) => w.includes("blank header"))).toBe(true);
  });
});

describe("parseCsvFile — duplicate and Unicode headers", () => {
  it("preserves both values of a duplicated header", async () => {
    const file = new File(["region,region\nNorth,South"], "dup.csv", { type: "text/csv" });
    const parsed = await parseCsvFile(file);
    expect(parsed.columns.map((c) => c.name)).toEqual(["region", "region_2"]);
    expect(parsed.rows[0]).toEqual({ region: "North", region_2: "South" });
    expect(parsed.warnings.some((w) => w.includes("Duplicate column"))).toBe(true);
  });

  it("preserves Unicode column names", async () => {
    const file = new File(["région,売上\nNord,120"], "unicode.csv", { type: "text/csv" });
    const parsed = await parseCsvFile(file);
    expect(parsed.columns.map((c) => c.name)).toEqual(["région", "売上"]);
    expect(parsed.rows[0]["売上"]).toBe("120");
  });

  it("infers a mixed-type column as string (no silent numeric coercion)", async () => {
    const file = new File(["value\n1\n2\nnot-a-number"], "mixed.csv", { type: "text/csv" });
    const parsed = await parseCsvFile(file);
    expect(parsed.columns[0].type).toBe("string");
  });

  it("reports malformed rows instead of silently dropping them", async () => {
    const file = new File(["a,b\n1,2\n3"], "malformed.csv", { type: "text/csv" });
    const parsed = await parseCsvFile(file);
    expect(parsed.totalRows).toBe(2);
    expect(parsed.warnings[0]).toMatch(/formatting issues/i);
  });
});

describe("toNormalizedDataset", () => {
  it("converts numbers, booleans, dates and missing values consistently", async () => {
    const file = new File(
      ["region,revenue,in_stock,date,note\nNorth,2400.50,yes,2025-01-05,ok\nSouth,,no,2025-01-06,"],
      "mixed.csv",
      { type: "text/csv" }
    );
    const parsed = await parseCsvFile(file);
    const normalized = toNormalizedDataset(parsed);
    expect(normalized.columns.map((c) => c.type)).toEqual([
      "string",
      "number",
      "boolean",
      "date",
      "string",
    ]);
    expect(normalized.rows[0]).toEqual(["North", 2400.5, true, "2025-01-05", "ok"]);
    expect(normalized.rows[1]).toEqual(["South", null, false, "2025-01-06", null]);
    expect(normalized.warnings).toHaveLength(0);
  });

  it("reports conversion errors for an invalid date instead of dropping the row", () => {
    const parsed = {
      fileName: "x.csv",
      totalRows: 1,
      warnings: [],
      columns: [
        { name: "date", type: "date" as const },
        { name: "value", type: "number" as const },
      ],
      rows: [{ date: "2025-13-40", value: "12" }],
    };
    const normalized = toNormalizedDataset(parsed);
    expect(normalized.rows[0][0]).toBe("2025-13-40");
    expect(normalized.warnings.length).toBeGreaterThan(0);
  });

  it("produces the same normalized rows for CSV, JSON and XLSX equivalents", async () => {
    const csvFile = new File(["name,amount\nalpha,10\nbeta,20"], "d.csv", { type: "text/csv" });
    const jsonFile = new File(
      [JSON.stringify([{ name: "alpha", amount: 10 }, { name: "beta", amount: 20 }])],
      "d.json",
      { type: "application/json" }
    );

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["name", "amount"], ["alpha", 10], ["beta", 20]]), "S1");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
    const xlsxFile = new File([buf], "d.xlsx");

    const [csv, json, xlsx] = await Promise.all([
      parseCsvFile(csvFile),
      parseJsonFile(jsonFile),
      parseXlsxFile(xlsxFile),
    ]);
    const shape = (p: Awaited<ReturnType<typeof parseDataFile>>) => {
      const n = toNormalizedDataset(p);
      return { cols: n.columns.map((c) => `${c.name}:${c.type}`), rows: n.rows };
    };
    expect(shape(json)).toEqual(shape(csv));
    expect(shape(xlsx)).toEqual(shape(csv));
  });

  it("escapes engine CSV and keeps Unicode/null representation", async () => {
    const file = new File(['name,note\nA,"line, one"\n"B",'], "q.csv", { type: "text/csv" });
    const parsed = await parseCsvFile(file);
    const csv = toEngineCsv(parsed);
    expect(csv).toContain('"line, one"');
    const payload = JSON.parse(toPythonPayload(parsed));
    expect(payload.columns[0].name).toBe("name");
    expect(payload.rows[1][1]).toBeNull();
  });
});
