import type { ParsedCsv } from "./csv";
import type { QueryResult } from "./duckdb";

export const MAIN_TABLE_NAME = "data";
const HISTORY_RESULT_ROW_CAP = 5;

/**
 * Produces a compact, LLM-friendly description of the table: name, row count,
 * and columns with inferred types. Deliberately contains no raw sample rows —
 * column metadata is enough for the model to write correct SQL without
 * sending real data values off the device by default.
 *
 * The returned text is wrapped in delimiters so the API can mark it as
 * untrusted data rather than instructions.
 */
export function buildSchemaDescription(csv: ParsedCsv): string {
  const columnLines = csv.columns
    .map((c) => `  - ${c.name} (${c.type})`)
    .join("\n");

  return [
    `Table name: ${MAIN_TABLE_NAME}`,
    `Total rows: ${csv.totalRows}`,
    `Columns:`,
    columnLines,
  ].join("\n");
}

/**
 * Compact, capped summary of a result for conversation history — enough for
 * the model to resolve "that"/"it"/"break it down further" style follow-ups,
 * without letting old full result tables leave the browser.
 */
export const HIDDEN_RESULT_SUMMARY = "Result preview hidden by user privacy setting.";

export function summarizeResultForHistory(result: QueryResult, includePreview = true): string {
  if (!includePreview) return HIDDEN_RESULT_SUMMARY;
  if (result.rows.length === 0) {
    return "0 rows returned.";
  }
  const shown = result.rows.slice(0, HISTORY_RESULT_ROW_CAP);
  const lines = shown.map((row) =>
    result.columns.map((c) => `${c}=${row[c] ?? "null"}`).join(", ")
  );
  const suffix =
    result.rows.length > HISTORY_RESULT_ROW_CAP
      ? `\n(... ${result.rows.length - HISTORY_RESULT_ROW_CAP} more row(s), ${result.rows.length} total)`
      : "";
  return lines.join("\n") + suffix;
}

/**
 * Builds a purely local caption for simple scalar results so those answers do
 * not require an extra external LLM call. Returns null for anything complex.
 */
export function localResultSummary(result: QueryResult): string | null {
  if (result.rows.length === 1 && result.columns.length === 1) {
    const col = result.columns[0];
    const value = result.rows[0][col];
    return `${col}: ${value === null || value === undefined ? "null" : String(value)}`;
  }
  if (result.rows.length === 0) return "The query returned no rows.";
  return null;
}
