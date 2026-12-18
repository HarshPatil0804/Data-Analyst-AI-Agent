import Papa from "papaparse";
import type { ColumnType, ParsedCsv } from "./csv.js";
import { parseNumericLike, type NumericKind } from "./numericNormalization.js";

export type ScalarValue = string | number | boolean | null;

export interface ColumnProvenance {
  name: string;
  type: ColumnType;
  missingCount: number;
  invalidCount: number;
  ambiguousCount: number;
  normalizedNumericCount: number;
  numericKinds: Partial<Record<NumericKind, number>>;
  transformations: string[];
}

export interface NormalizedDataset {
  columns: { name: string; type: ColumnType }[];
  /** Row-major values aligned with columns. "" becomes null. */
  rows: ScalarValue[][];
  /** Non-fatal conversion issues found while normalizing. */
  warnings: string[];
  /** Per-column cleaning decisions and counts. Original parsed rows are never modified. */
  provenance: ColumnProvenance[];
}

const MAX_ROW_WARNINGS_PER_COLUMN = 5;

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

interface ConvertContext {
  warnings: string[];
  warningCounts: Map<string, number>;
  provenance: ColumnProvenance;
}

function warnOnce(ctx: ConvertContext, message: string): void {
  const count = (ctx.warningCounts.get(ctx.provenance.name) ?? 0) + 1;
  ctx.warningCounts.set(ctx.provenance.name, count);
  if (count <= MAX_ROW_WARNINGS_PER_COLUMN) ctx.warnings.push(message);
}

function convertCell(
  value: string,
  type: ColumnType,
  rowNumber: number,
  columnName: string,
  ctx: ConvertContext
): ScalarValue {
  if (value === undefined || value === null || String(value).trim() === "") {
    ctx.provenance.missingCount += 1;
    return null;
  }
  const provenance = ctx.provenance;
  switch (type) {
    case "number": {
      const parsed = parseNumericLike(value);
      if (parsed.status === "number" && parsed.value !== null) {
        provenance.normalizedNumericCount += 1;
        if (parsed.kind) {
          provenance.numericKinds[parsed.kind] = (provenance.numericKinds[parsed.kind] ?? 0) + 1;
        }
        const rule = `normalized_numeric:${parsed.rule}`;
        if (!provenance.transformations.includes(rule)) provenance.transformations.push(rule);
        return parsed.value;
      }
      if (parsed.status === "ambiguous") {
        provenance.ambiguousCount += 1;
        warnOnce(
          ctx,
          `Row ${rowNumber}, column "${columnName}": "${value}" has an ambiguous numeric format (${parsed.rule}) and was treated as missing.`
        );
      } else {
        provenance.invalidCount += 1;
        warnOnce(
          ctx,
          `Row ${rowNumber}, column "${columnName}": "${value}" is not a valid number (${parsed.rule}) and was treated as missing.`
        );
      }
      return null;
    }
    case "boolean": {
      const lower = value.trim().toLowerCase();
      if (["true", "yes", "y"].includes(lower)) return true;
      if (["false", "no", "n"].includes(lower)) return false;
      provenance.invalidCount += 1;
      warnOnce(
        ctx,
        `Row ${rowNumber}, column "${columnName}": "${value}" is not a boolean and was treated as missing.`
      );
      return null;
    }
    case "date": {
      const iso = canonicalDate(value);
      if (!iso) {
        provenance.invalidCount += 1;
        warnOnce(
          ctx,
          `Row ${rowNumber}, column "${columnName}": "${value}" is not a valid date; kept as text.`
        );
        return value;
      }
      const rule = "normalized_date:ISO-8601";
      if (!provenance.transformations.includes(rule)) provenance.transformations.push(rule);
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
 * silently dropped or guessed. Original raw rows in ParsedCsv are untouched.
 */
export function toNormalizedDataset(parsed: ParsedCsv): NormalizedDataset {
  const warnings: string[] = [];
  const warningCounts = new Map<string, number>();
  const provenance: ColumnProvenance[] = parsed.columns.map((c) => ({
    name: c.name,
    type: c.type,
    missingCount: 0,
    invalidCount: 0,
    ambiguousCount: 0,
    normalizedNumericCount: 0,
    numericKinds: {},
    transformations: [],
  }));
  const rows = parsed.rows.map((row, rowIndex) =>
    parsed.columns.map((col, colIndex) =>
      convertCell(row[col.name] ?? "", col.type, rowIndex + 1, col.name, {
        warnings,
        warningCounts,
        provenance: provenance[colIndex],
      })
    )
  );
  for (const prov of provenance) {
    const perColumnWarnings = warningCounts.get(prov.name) ?? 0;
    if (perColumnWarnings > MAX_ROW_WARNINGS_PER_COLUMN) {
      warnings.push(
        `Column "${prov.name}": ${perColumnWarnings - MAX_ROW_WARNINGS_PER_COLUMN} additional conversion issue(s) were also treated as missing; see provenance counts.`
      );
    }
    if (
      prov.ambiguousCount > 0 &&
      !warnings.some((w) => w.includes(`column "${prov.name}"`) && w.includes("ambiguous numeric format"))
    ) {
      warnings.push(
        `Column "${prov.name}": ${prov.ambiguousCount} ambiguous numeric value(s) (ambiguous numeric format) were treated as missing instead of guessed.`
      );
    }
    if (prov.invalidCount > 0) {
      prov.transformations.push(`invalid_values_set_to_null:${prov.invalidCount}`);
    }
    if (prov.ambiguousCount > 0) {
      prov.transformations.push(`ambiguous_values_set_to_null:${prov.ambiguousCount}`);
    }
    if (prov.missingCount > 0) {
      prov.transformations.push(`missing_values_counted:${prov.missingCount}`);
    }
  }
  return { columns: parsed.columns.map((c) => ({ name: c.name, type: c.type })), rows, warnings, provenance };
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
