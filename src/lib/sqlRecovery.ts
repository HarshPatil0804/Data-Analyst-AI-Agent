import type { ParsedCsv } from "./csv";
import { profileDataset } from "./semanticProfiling";

export interface SqlRecoveryResult {
  sql: string;
  repaired: boolean;
  explanation?: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Deterministic, narrow SQL repair for known conversion failures. It only
 * removes redundant CAST/TRY_CAST wrappers around columns that are already
 * numeric in the normalized table representation. It never weakens the
 * SQL validator and never turns invalid values into zero.
 */
export function repairSqlConversion(sql: string, csv: ParsedCsv, errorMessage: string): SqlRecoveryResult {
  const conversionError = /could not convert|conversion error|could not cast|invalid input syntax|out of range/i.test(
    errorMessage
  );
  if (!conversionError) return { sql, repaired: false };

  const profile = profileDataset(csv);
  const numericColumns = new Set(
    csv.columns
      .filter((c) => c.type === "number")
      .map((c) => c.name)
  );
  let repairedSql = sql;

  for (const col of csv.columns) {
    if (!numericColumns.has(col.name)) continue;
    const ident = escapeRegExp(quoteIdent(col.name));
    const bare = escapeRegExp(col.name);
    const patterns: RegExp[] = [
      new RegExp(`TRY_CAST\\s*\\(\\s*${ident}\\s+AS\\s+(?:DOUBLE|DECIMAL(?:\\s*\\([^)]*\\))?|FLOAT|REAL)\\s*\\)`, "gi"),
      new RegExp(`TRY_CAST\\s*\\(\\s*${bare}\\s+AS\\s+(?:DOUBLE|DECIMAL(?:\\s*\\([^)]*\\))?|FLOAT|REAL)\\s*\\)`, "gi"),
      new RegExp(`CAST\\s*\\(\\s*${ident}\\s+AS\\s+(?:DOUBLE|DECIMAL(?:\\s*\\([^)]*\\))?|FLOAT|REAL)\\s*\\)`, "gi"),
      new RegExp(`CAST\\s*\\(\\s*${bare}\\s+AS\\s+(?:DOUBLE|DECIMAL(?:\\s*\\([^)]*\\))?|FLOAT|REAL)\\s*\\)`, "gi"),
      new RegExp(`${ident}\\s*::\\s*(?:DOUBLE|DECIMAL(?:\\s*\\([^)]*\\))?|FLOAT|REAL)\\b`, "gi"),
    ];
    for (const pattern of patterns) {
      repairedSql = repairedSql.replace(pattern, quoteIdent(col.name));
    }
  }

  if (repairedSql !== sql) {
    const affected = profile.columns
      .filter((p) => p.normalizedNumeric && new RegExp(`\\b${escapeRegExp(p.name)}\\b`, "i").test(sql))
      .map((p) => p.name);
    return {
      sql: repairedSql,
      repaired: true,
      explanation: `Removed redundant conversion around already-normalized numeric column(s): ${affected.join(", ") || "numeric columns"}.`,
    };
  }
  return { sql, repaired: false };
}

function columnMentioned(errorMessage: string, name: string): boolean {
  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRegExp(name)}(?=$|[^\\p{L}\\p{N}_])`, "iu").test(errorMessage);
}

/**
 * Builds an actionable error that identifies affected columns, error category,
 * invalid/ambiguous counts and corrective action instead of a generic failure.
 */
export function describeActionableSqlError(csv: ParsedCsv, errorMessage: string): string {
  const profile = profileDataset(csv);
  const affected = profile.columns.filter(
    (p) =>
      columnMentioned(errorMessage, p.name) ||
      ((p.invalidCount > 0 || p.ambiguousCount > 0) && /could not convert|conversion error/i.test(errorMessage))
  );
  const conversion = /could not convert|conversion error|could not cast|invalid input syntax/i.test(errorMessage);
  const category = conversion ? "numeric conversion" : "SQL execution";
  const details = affected
    .map((p) => {
      const parts = [
        `"${p.name}" (${p.semanticType}${p.normalizedNumeric ? ", already normalized in table data" : ""})`,
      ];
      if (p.invalidCount > 0) parts.push(`${p.invalidCount} invalid value(s)`);
      if (p.ambiguousCount > 0) parts.push(`${p.ambiguousCount} ambiguous value(s)`);
      if (p.missingCount > 0) parts.push(`${p.missingCount} missing value(s)`);
      return parts.join(": ");
    })
    .join("; ");
  const action = conversion
    ? "Use the normalized numeric column directly without CAST/REGEXP_REPLACE. Invalid and ambiguous values are already NULL and disclosed; do not convert them to zero."
    : "Check the generated query against the column names, types and normalized values in the schema description.";
  return (
    `Query failed (${category}): ${errorMessage}. ` +
    (details ? `Affected column(s): ${details}. ` : "") +
    `Corrective action: ${action}`
  );
}
