import Papa from "papaparse";
import type { ColumnType, ParsedCsv } from "./csv.js";

export type ScalarValue = string | number | boolean | null;

export interface NormalizedDataset {
  columns: { name: string; type: ColumnType }[];
  /** Row-major values aligned with columns. "" becomes null. */
  rows: ScalarValue[][];
  /** Non-fatal conversion issues found while normalizing. */
  warnings: string[];
}

function canonicalDate(value: string): string | null {
  const trimmed = value.trim();
  let year: number, month: number, day: number;
  const iso = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    const us = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (!us) return null;
    month = Number(us[1]);
    day = Number(us[2]);
    year = Number(us[3]);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

function convertCell(
  value: string,
  type: ColumnType,
  rowNumber: number,
  columnName: string,
  warnings: string[]
): ScalarValue {
  if (value === undefined || value === null || value === "") return null;
  switch (type) {
    case "number": {
      const n = Number(value.trim());
      if (!Number.isFinite(n)) {
        warnings.push(
          `Row ${rowNumber}, column "${columnName}": "${value}" is not a number and was treated as missing.`
        );
        return null;
      }
      return n;
    }
    case "boolean": {
      const lower = value.trim().toLowerCase();
      if (["true", "yes", "y"].includes(lower)) return true;
      if (["false", "no", "n"].includes(lower)) return false;
      warnings.push(
        `Row ${rowNumber}, column "${columnName}": "${value}" is not a boolean and was treated as missing.`
      );
      return null;
    }
    case "date": {
      const iso = canonicalDate(value);
      if (!iso) {
        warnings.push(
          `Row ${rowNumber}, column "${columnName}": "${value}" is not a valid date; kept as text.`
        );
        return value;
      }
      return iso;
    }
    case "empty":
      return null;
    case "string":
    default:
      return value;
  }
}

/**
 * Converts the parsed string table into one normalized typed representation
 * shared by both engines. Missing values ("") become null. Number, boolean,
 * and date conversion problems are reported in warnings instead of being
 * silently dropped or guessed.
 */
export function toNormalizedDataset(parsed: ParsedCsv): NormalizedDataset {
  const warnings: string[] = [];
  const columns = parsed.columns.map((c) => ({ name: c.name, type: c.type }));
  const rows = parsed.rows.map((row, rowIndex) =>
    columns.map((col) =>
      convertCell(row[col.name] ?? "", col.type, rowIndex + 1, col.name, warnings)
    )
  );
  return { columns, rows, warnings };
}

/**
 * Builds standard CSV text from the normalized dataset for DuckDB. Uses the
 * app's normalized representation rather than the original file bytes, so
 * CSV, XLSX and JSON all load with the same columns, types, nulls, and
 * Unicode names. Quoting is handled by PapaParse.
 */
export function toEngineCsv(parsed: ParsedCsv): string {
  const normalized = toNormalizedDataset(parsed);
  const table: string[][] = [
    normalized.columns.map((c) => c.name),
    ...normalized.rows.map((row) =>
      row.map((value) => (value === null ? "" : String(value)))
    ),
  ];
  return Papa.unparse(table, { newline: "\n" });
}

/** JSON payload sent to the Pyodide worker, using the same normalized rows. */
export function toPythonPayload(parsed: ParsedCsv): string {
  const normalized = toNormalizedDataset(parsed);
  return JSON.stringify({
    columns: normalized.columns,
    rows: normalized.rows,
  });
}
