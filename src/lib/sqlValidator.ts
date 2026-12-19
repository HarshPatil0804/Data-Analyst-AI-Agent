import type { ParsedCsv } from "./csv";
import { MAIN_TABLE_NAME } from "./schema";

export interface ValidationResult {
  valid: boolean;
  /** The SQL that should actually be executed (may have a LIMIT appended/capped). */
  sql: string;
  reason?: string;
}

// Row cap protects two things at once: DuckDB-WASM's in-browser memory, and
// our current unvirtualized HTML table. Also enforced at execution time in
// duckdb.ts, so a larger LIMIT in generated SQL cannot bypass it.
export const MAX_RESULT_ROWS = 5000;

const FORBIDDEN_KEYWORDS = [
  "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE", "TRUNCATE",
  "ATTACH", "DETACH", "COPY", "EXPORT", "IMPORT", "PRAGMA", "INSTALL",
  "LOAD", "CALL", "GRANT", "REVOKE", "VACUUM", "REPLACE", "MERGE", "SET",
];

// Functions that can read external files, inspect the host, or reach other
// databases. Blocking these closes the main SQL-level exfiltration paths
// (read_csv, read_parquet, httpfs, system catalogs, etc.).
const FORBIDDEN_FUNCTIONS = new Set([
  "READ_CSV", "READ_CSV_AUTO", "READ_JSON", "READ_JSON_AUTO", "READ_NDJSON",
  "READ_NDJSON_AUTO", "READ_PARQUET", "READ_TEXT", "READ_BLOB", "GLOB",
  "SNIFF_CSV", "PARQUET_SCAN", "CSV_SCAN", "JSON_SCAN", "DELTA_SCAN",
  "ICEBERG_SCAN", "POSTGRES_SCAN", "SQLITE_SCAN", "MYSQL_SCAN", "HTTPFS",
  "GETENV", "CURRENT_SETTING", "SET_CONFIG", "QUERY", "QUERY_TABLE",
  "SYSTEM", "CURRENT_SCHEMA", "CURRENT_DATABASE", "CURRENT_CATALOG",
]);

// System tables/schemas must never be queried.
const FORBIDDEN_IDENTIFIER_PREFIXES = [
  "DUCKDB_", "PRAGMA_", "SQLITE_", "INFORMATION_SCHEMA", "PG_CATALOG",
];

const KNOWN_KEYWORDS_AND_FUNCTIONS = new Set([
  "SELECT", "FROM", "WHERE", "GROUP", "BY", "ORDER", "LIMIT", "AS", "AND",
  "OR", "NOT", "NULL", "IS", "IN", "LIKE", "ILIKE", "BETWEEN", "DESC", "ASC",
  "DISTINCT", "HAVING", "CASE", "WHEN", "THEN", "ELSE", "END", "INTERVAL",
  "WITH", "ALL", "ANY", "EXISTS", "TRUE", "FALSE", "OVER", "PARTITION",
  "UNION", "INTERSECT", "EXCEPT", "JOIN", "ON", "INNER", "LEFT", "RIGHT",
  "FULL", "OUTER", "CROSS", "USING", "FILTER", "ROWS", "RANGE", "PRECEDING",
  "FOLLOWING", "UNBOUNDED", "CURRENT", "ROW", "NULLS", "FIRST", "LAST",
  "COUNT", "SUM", "AVG", "MIN", "MAX", "ROUND", "CAST", "COALESCE", "NULLIF",
  "DATE_TRUNC", "STRFTIME", "EXTRACT", "DATE_PART", "YEAR", "MONTH", "DAY",
  "NOW", "TODAY", "CURRENT_DATE", "CURRENT_TIMESTAMP", "LOWER", "UPPER",
  "TRIM", "LENGTH", "SUBSTR", "SUBSTRING", "CONCAT", "REPLACE_STR", "ABS",
  "FLOOR", "CEIL", "POWER", "SQRT", "STDDEV", "STDDEV_POP", "STDDEV_SAMP",
  "VARIANCE", "MEDIAN", "QUANTILE", "QUANTILE_CONT", "LIST", "ARRAY_AGG",
  "STRING_AGG", "REGEXP_MATCHES", "REGEXP_REPLACE", "CORR", "INT", "INTEGER",
  "BIGINT", "VARCHAR", "DOUBLE", "REAL", "NUMERIC", "DECIMAL", "BOOLEAN",
  "DATE", "TIMESTAMP", "ROW_NUMBER", "RANK", "DENSE_RANK", "LAG", "LEAD",
  "NTILE", "PERCENT_RANK", "CUME_DIST", "FIRST_VALUE", "LAST_VALUE",
  "TRY_CAST", "IF", "GREATEST", "LEAST", "SIGN", "LN", "LOG", "LOG10", "EXP",
]);

// Unicode-aware identifier: quoted "..." or unquoted letter/underscore start.
const IDENT_PATTERN = String.raw`"(?:[^"]|"")*"|[\p{L}_][\p{L}\p{N}_]*`;
const FROM_RE = new RegExp(String.raw`\bFROM\s+(${IDENT_PATTERN})`, "giu");
const JOIN_RE = new RegExp(String.raw`\bJOIN\s+(${IDENT_PATTERN})`, "giu");
const ALIAS_RE = new RegExp(String.raw`\bAS\s+(${IDENT_PATTERN})`, "giu");

function unquoteIdent(ident: string): string {
  if (ident.startsWith('"') && ident.endsWith('"')) {
    return ident.slice(1, -1).replace(/""/g, '"');
  }
  return ident;
}

export function validateSql(rawSql: string, csv: ParsedCsv): ValidationResult {
  const trimmed = rawSql.trim();
  if (!trimmed) {
    return fail(rawSql, "The model returned an empty query.");
  }

  const stripped = stripStringLiteralsAndComments(trimmed);

  if (stripped.includes(";")) {
    return fail(rawSql, "Multiple statements in one query aren't allowed.");
  }

  const firstToken = stripped.trim().split(/\s+/)[0]?.toUpperCase();
  if (firstToken !== "SELECT") {
    return fail(
      rawSql,
      `Only plain SELECT queries are allowed — this one started with "${firstToken ?? "?"}".`
    );
  }

  // Validate quoted identifiers separately, then replace them with a neutral
  // placeholder so keyword/function checks don't false-positive on a quoted
  // column literally named e.g. "update".
  const quotedIdents: string[] = [];
  const withoutQuoted = stripped.replace(/"(?:[^"]|"")*"/g, (m) => {
    quotedIdents.push(unquoteIdent(m));
    return " QIDENT ";
  });

  const upperStripped = withoutQuoted.toUpperCase();
  // REPLACE(...) is a read-only string function; the REPLACE statement keyword
  // (REPLACE INTO ...) does not have an opening parenthesis after it.
  const keywordScan = upperStripped.replace(/\bREPLACE\s*\(/g, "FUNC (");
  for (const keyword of FORBIDDEN_KEYWORDS) {
    if (new RegExp(`\\b${keyword}\\b`).test(keywordScan)) {
      return fail(rawSql, `Query contains a disallowed keyword: ${keyword}.`);
    }
  }

  for (const match of withoutQuoted.matchAll(/\b([\p{L}_][\p{L}\p{N}_]*)\s*\(/gu)) {
    const fn = match[1].toUpperCase();
    if (FORBIDDEN_FUNCTIONS.has(fn) || fn.startsWith("DUCKDB_") || fn.startsWith("PRAGMA_")) {
      return fail(rawSql, `Query uses a disallowed function: ${match[1]}.`);
    }
  }

  const tableChecks = [...stripped.matchAll(FROM_RE), ...stripped.matchAll(JOIN_RE)];
  for (const m of tableChecks) {
    const ident = unquoteIdent(m[1]);
    if (ident.toLowerCase() !== MAIN_TABLE_NAME.toLowerCase()) {
      return fail(rawSql, `Query references an unknown table "${ident}".`);
    }
  }

  // Schema-qualified table references (e.g. information_schema.tables) are
  // rejected; table-qualified columns (data.region) are allowed.
  for (const m of withoutQuoted.matchAll(/\b([\p{L}_][\p{L}\p{N}_]*)\s*\.\s*([\p{L}_][\p{L}\p{N}_]*)/gu)) {
    if (m[1].toLowerCase() !== MAIN_TABLE_NAME.toLowerCase()) {
      return fail(rawSql, "Schema-qualified table references aren't allowed.");
    }
  }

  const aliases = new Set<string>();
  for (const m of stripped.matchAll(ALIAS_RE)) {
    aliases.add(unquoteIdent(m[1]).toLowerCase());
  }
  const knownColumns = new Set(csv.columns.map((c) => c.name.toLowerCase()));

  // Quoted identifiers: allow table, known columns, aliases, or keyword-like
  // aliases; anything else is a hallucinated reference.
  for (const q of quotedIdents) {
    const lower = q.toLowerCase();
    if (lower === MAIN_TABLE_NAME.toLowerCase()) continue;
    if (knownColumns.has(lower) || aliases.has(lower)) continue;
    if (KNOWN_KEYWORDS_AND_FUNCTIONS.has(q.toUpperCase())) continue;
    return fail(rawSql, `Query references column(s) that don't exist in this dataset: ${q}.`);
  }

  const unquoted = withoutQuoted.replace(/\bSELECT\b/gi, "SELECT");
  const unknown = new Set<string>();
  for (const match of unquoted.matchAll(
    /(?<![\p{L}\p{N}_])([\p{L}_][\p{L}\p{N}_]*)(?![\p{L}\p{N}_])(?!\s*\()/gu
  )) {
    const ident = match[1];
    const upper = ident.toUpperCase();
    const lower = ident.toLowerCase();
    if (KNOWN_KEYWORDS_AND_FUNCTIONS.has(upper)) continue;
    if (lower === MAIN_TABLE_NAME.toLowerCase()) continue;
    if (knownColumns.has(lower)) continue;
    if (aliases.has(lower)) continue;
    if (lower === "qident") continue;
    if (FORBIDDEN_IDENTIFIER_PREFIXES.some((p) => upper.startsWith(p))) {
      return fail(rawSql, `Query references a disallowed system identifier: ${ident}.`);
    }
    unknown.add(ident);
  }

  if (unknown.size > 0) {
    return fail(
      rawSql,
      `Query references column(s) that don't exist in this dataset: ${[...unknown].join(", ")}.`
    );
  }

  const { sql: finalSql, reason } = enforceRowLimit(trimmed);
  if (reason) return fail(rawSql, reason);
  return { valid: true, sql: finalSql };
}

/**
 * Appends a LIMIT when absent, and caps an existing numeric LIMIT that is
 * larger than MAX_RESULT_ROWS. Execution also slices results defensively.
 */
/**
 * Replaces string literal, quoted identifier and comment contents with spaces
 * while preserving length, so keyword/limit positions match the original SQL.
 */
function maskSqlLiteralsAndComments(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === "'" || ch === '"') {
      out += " ";
      i += 1;
      while (i < sql.length) {
        if (sql[i] === ch) {
          if (sql[i + 1] === ch) {
            out += "  ";
            i += 2;
            continue;
          }
          out += " ";
          i += 1;
          break;
        }
        out += " ";
        i += 1;
      }
      continue;
    }
    if (ch === "-" && next === "-") {
      while (i < sql.length && sql[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) {
        out += " ";
        i += 1;
      }
      if (i < sql.length) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function enforceRowLimit(sql: string): { sql: string; reason?: string } {
  const masked = maskSqlLiteralsAndComments(sql);
  const limitMatches = [...masked.matchAll(/\bLIMIT\s+(\d+)\b/gi)];
  if (limitMatches.length === 0) {
    if (/\bLIMIT\b/i.test(masked)) {
      return { sql, reason: "LIMIT must use a numeric literal." };
    }
    return { sql: `${sql} LIMIT ${MAX_RESULT_ROWS}` };
  }
  const last = limitMatches[limitMatches.length - 1];
  const value = Number(last[1]);
  if (!Number.isFinite(value)) {
    return { sql, reason: "LIMIT must use a numeric literal." };
  }
  if (value > MAX_RESULT_ROWS) {
    const start = last.index ?? 0;
    const end = start + last[0].length;
    return {
      sql: `${sql.slice(0, start)}LIMIT ${MAX_RESULT_ROWS}${sql.slice(end)}`,
    };
  }
  return { sql };
}

function stripStringLiteralsAndComments(sql: string): string {
  let result = sql.replace(/'(?:[^']|'')*'/g, "''");
  result = result.replace(/--.*$/gm, "");
  result = result.replace(/\/\*[\s\S]*?\*\//g, "");
  return result;
}

function fail(sql: string, reason: string): ValidationResult {
  console.warn("[sqlValidator] rejected query:", { sql, reason });
  return { valid: false, sql, reason };
}
