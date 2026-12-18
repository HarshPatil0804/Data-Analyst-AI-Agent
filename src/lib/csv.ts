import Papa from "papaparse";
import { parseNumericLike } from "./numericNormalization.js";

export type ColumnType = "number" | "string" | "boolean" | "date" | "empty";

export interface ParsedColumn {
  name: string;
  type: ColumnType;
}

export interface ParsedCsv {
  fileName: string;
  columns: ParsedColumn[];
  /** All rows, as raw string values keyed by normalized column name. */
  rows: Record<string, string>[];
  totalRows: number;
  /** Non-fatal issues worth surfacing to the user (bad rows, empty columns, etc). */
  warnings: string[];
}

export const MAX_ACCEPTED_SIZE_BYTES = 25 * 1024 * 1024; // 25MB — generous for a client-side demo

// If a file isn't actually UTF-8 (e.g. saved as Windows-1252/Latin-1 from
// Excel), the browser's decoder swaps undecodable bytes for U+FFFD. That's
// not a crash — parsing still "succeeds" — but the data is silently
// corrupted unless we say something. Sample a bounded number of rows rather
// than scanning everything, so this stays cheap even near the size cap.
const ENCODING_SAMPLE_ROWS = 200;
const REPLACEMENT_CHAR = "\uFFFD";

const BOOLEAN_VALUES = new Set([
  "true",
  "false",
  "yes",
  "no",
  "y",
  "n",
]);

// Matches common unambiguous date shapes: 2024-01-30, 2024/01/30, 01-30-2024, etc.
// Deliberately conservative so we don't misclassify plain numbers or free text as dates.
const DATE_REGEX =
  /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$|^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/;

export class CsvValidationError extends Error {}

export function assertIsCsvFile(file: File): void {
  const nameLooksLikeCsv = file.name.toLowerCase().endsWith(".csv");
  if (!nameLooksLikeCsv) {
    throw new CsvValidationError(
      `"${file.name}" doesn't look like a CSV file. Please upload a .csv file.`
    );
  }
  if (file.size === 0) {
    throw new CsvValidationError(`"${file.name}" is empty.`);
  }
  if (file.size > MAX_ACCEPTED_SIZE_BYTES) {
    throw new CsvValidationError(
      `"${file.name}" is larger than 25MB. Try a smaller file for this demo.`
    );
  }
}

/**
 * Normalizes a header row: strips a UTF-8 BOM, trims whitespace, fills blank
 * header cells with column_<n>, and makes duplicate names unique by appending
 * _2, _3, ... This prevents silent column loss (object keys and DuckDB tables
 * cannot hold two identically named columns). Comparison is case-insensitive
 * because DuckDB identifiers are case-insensitive.
 */
export function resolveColumnNames(rawColumns: string[]): {
  names: string[];
  warnings: string[];
} {
  const used = new Set<string>();
  const names: string[] = [];
  const duplicateRenames: string[] = [];
  const blankCount = { n: 0 };

  rawColumns.forEach((raw, i) => {
    const base = String(raw ?? "").replace(/^\uFEFF/, "").trim();
    let name = base;
    if (!name) {
      name = `column_${i + 1}`;
      blankCount.n += 1;
    }
    if (used.has(name.toLowerCase())) {
      let suffix = 2;
      let candidate = `${name}_${suffix}`;
      while (used.has(candidate.toLowerCase())) {
        suffix += 1;
        candidate = `${name}_${suffix}`;
      }
      duplicateRenames.push(`"${name}" -> "${candidate}"`);
      name = candidate;
    }
    used.add(name.toLowerCase());
    names.push(name);
  });

  const warnings: string[] = [];
  if (duplicateRenames.length > 0) {
    warnings.push(
      `Duplicate column name(s) were renamed so no data is lost: ${duplicateRenames.join(", ")}.`
    );
  }
  if (blankCount.n > 0) {
    warnings.push(
      `${blankCount.n} blank header cell(s) were given fallback names (column_<n>).`
    );
  }
  return { names, warnings };
}

export function inferColumnType(
  values: Array<string | undefined | null>,
  columnName = ""
): ColumnType {
  const nonEmpty = values.filter((v) => v !== undefined && v !== null && String(v).trim() !== "");
  if (nonEmpty.length === 0) return "empty";

  const strings = nonEmpty.map((v) => String(v));
  // Scan every value, not just a sample — a column that is numeric for the
  // first 100 rows and text later must be typed as string, otherwise those
  // later values would be silently converted to null by an engine.
  if (strings.every((v) => BOOLEAN_VALUES.has(v.trim().toLowerCase()))) {
    return "boolean";
  }
  if (strings.every((v) => DATE_REGEX.test(v.trim()))) {
    return "date";
  }

  const key = columnName.trim().toLowerCase().replace(/[\s.-]+/g, "_");
  const identifierName =
    /(^id$|_id$|^id_|identifier|order|invoice|receipt|sku|postal|zip|pincode|pin_code|phone|mobile|contact|account|card|iban|isbn|barcode)/.test(
      key
    );
  if (identifierName) return "string";

  const parsed = strings.map((v) => parseNumericLike(v));
  const validCount = parsed.filter((p) => p.status === "number").length;
  const measureName = /(revenue|sales?|amount|price|profit|cost|expense|income|quantity|qty|units|tax|discount)/.test(key);
  const numericEnough = validCount === strings.length || (measureName && validCount / strings.length >= 0.6);
  if (numericEnough) {
    // Leading-zero codes and long digit codes are identifiers, not measures.
    const leadingZero = strings.some((v) => /^[+-]?0\d+([.,]\d+)?$/.test(v.trim().normalize("NFKC")));
    const allDigits = strings.every((v) => /^[+-]?\d+$/.test(v.trim()));
    const uniqueRatio = new Set(strings).size / strings.length;
    const averageLength =
      strings.reduce((sum, v) => sum + v.trim().replace(/^[+-]/, "").length, 0) / strings.length;
    if (leadingZero || (allDigits && averageLength >= 8 && uniqueRatio > 0.8)) return "string";
    return "number";
  }
  return "string";
}

function detectEncodingIssue(rows: Record<string, string>[]): boolean {
  const sample = rows.slice(0, ENCODING_SAMPLE_ROWS);
  return sample.some((row) =>
    Object.values(row).some((v) => typeof v === "string" && v.includes(REPLACEMENT_CHAR))
  );
}

/**
 * Shared by every format's parser (csv/xlsx/json): given a column-name list
 * and normalized string rows, infers types and builds the warnings list the
 * same way regardless of where the rows came from. Each format-specific
 * parser is responsible for its OWN fatal validation (empty file, wrong
 * shape, etc.) before calling this — this only ever produces a valid
 * result, never throws.
 */
export function buildParsedTable(
  fileName: string,
  rawColumns: string[],
  rows: Record<string, string>[],
  options: { checkEncoding?: boolean; extraWarnings?: string[] } = {}
): ParsedCsv {
  const warnings: string[] = [...(options.extraWarnings ?? [])];

  const columns: ParsedColumn[] = rawColumns.map((name) => ({
    name,
    type: inferColumnType(rows.map((row) => row[name]), name),
  }));

  const emptyColumns = columns.filter((c) => c.type === "empty");
  if (emptyColumns.length > 0) {
    warnings.push(
      `${emptyColumns.length} column(s) appear to be entirely empty: ${emptyColumns
        .map((c) => c.name)
        .join(", ")}.`
    );
  }

  if (options.checkEncoding && detectEncodingIssue(rows)) {
    warnings.push(
      "Some characters couldn't be read correctly and were replaced with \uFFFD — " +
        "this file may not be UTF-8 encoded. Try re-saving it as UTF-8 if the data looks garbled."
    );
  }

  return { fileName, columns, rows, totalRows: rows.length, warnings };
}

export function parseCsvFile(file: File): Promise<ParsedCsv> {
  return new Promise((resolve, reject) => {
    try {
      assertIsCsvFile(file);
    } catch (err) {
      reject(err);
      return;
    }

    // Parse rows as arrays (not header:true) so duplicate header names can be
    // rename-resolved before any data is keyed by name — PapaParse's
    // header:true mode silently overwrites duplicate keys and loses a column.
    Papa.parse<string[]>(file, {
      header: false,
      skipEmptyLines: "greedy",
      complete: (result) => {
        const data = (result.data ?? []).filter(
          (row): row is string[] => Array.isArray(row)
        );
        if (data.length < 2) {
          reject(
            new CsvValidationError(
              `Couldn't find any data in "${file.name}". Check that it has a header row and at least one data row.`
            )
          );
          return;
        }

        const rawHeaderRow = data[0] ?? [];
        if (rawHeaderRow.length === 0) {
          reject(
            new CsvValidationError(
              `Couldn't find any data in "${file.name}". Check that it has a header row and at least one data row.`
            )
          );
          return;
        }

        const { names, warnings: headerWarnings } = resolveColumnNames(rawHeaderRow);
        const dataRows = data.slice(1);

        let mismatchedRows = 0;
        const rows: Record<string, string>[] = dataRows.map((cells) => {
          if (cells.length !== rawHeaderRow.length) mismatchedRows += 1;
          const row: Record<string, string> = {};
          names.forEach((name, i) => {
            const value = cells[i];
            row[name] = value === undefined || value === null ? "" : String(value);
          });
          return row;
        });

        const extraWarnings: string[] = [];
        if (mismatchedRows > 0) {
          extraWarnings.push(
            `${mismatchedRows} row(s) had formatting issues (mismatched field counts) and may be incomplete.`
          );
        }
        if (result.errors.length > 0) {
          const distinctReasons = new Set(result.errors.map((e) => e.code));
          extraWarnings.push(
            `${result.errors.length} row(s) had formatting issues (${Array.from(
              distinctReasons
            ).join(", ")}) and may be incomplete.`
          );
        }
        extraWarnings.push(...headerWarnings);

        resolve(
          buildParsedTable(file.name, names, rows, {
            checkEncoding: true,
            extraWarnings,
          })
        );
      },
      error: (err: Error) => {
        reject(new CsvValidationError(`Failed to parse "${file.name}": ${err.message}`));
      },
    });
  });
}
