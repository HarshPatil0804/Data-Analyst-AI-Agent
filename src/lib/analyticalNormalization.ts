import type { ParsedCsv } from "./csv";
import type { QueryResult } from "./duckdb";
import { numberOf } from "./chartStats";

const GEOGRAPHIC_DIMENSION_RE =
  /^(region|city|town|state|province|district|country|country_code|location|origin|destination|county|place)$/i;

function dimensionKey(column: string): string {
  return column
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/g, "_");
}

/** Geographic dimensions are grouped by a normalized key unless raw values are requested. */
export function isGeographicDimensionColumn(column: string): boolean {
  return GEOGRAPHIC_DIMENSION_RE.test(dimensionKey(column));
}

export function normalizedDimensionKey(column: string, value: unknown): string {
  const text = String(value ?? "");
  if (isGeographicDimensionColumn(column)) {
    return text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  }
  return text;
}

export function normalizedDimensionDisplay(value: unknown): string {
  const text = String(value ?? "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ");
  return text
    .split(" ")
    .map((word) => {
      if (!word) return word;
      const letters = word.replace(/[^\p{L}]/gu, "");
      // Normalize inconsistent casing while preserving short acronyms such as USA/UK.
      if (
        letters.length > 0 &&
        (word === word.toLowerCase() || (word === word.toUpperCase() && letters.length > 3))
      ) {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      }
      return word;
    })
    .join(" ");
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Portable case normalization for grouping. DuckDB-WASM does not provide INITCAP.
 * The raw column is not changed; the expression is used only in grouped projections.
 */
export function normalizedSqlColumn(column: string): string {
  const trimmed = `TRIM(${quoteIdent(column)})`;
  return `UPPER(SUBSTR(${trimmed}, 1, 1)) || LOWER(SUBSTR(${trimmed}, 2))`;
}

interface Token {
  word: string;
  start: number;
  end: number;
}

function topLevelTokens(sql: string): Token[] {
  const tokens: Token[] = [];
  let depth = 0;
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < sql.length) {
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && sql[i + 1] === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (ch === "(") {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === ")") {
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }
    if (depth === 0 && /[A-Za-z_]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < sql.length && /[A-Za-z0-9_]/.test(sql[i])) i += 1;
      tokens.push({ word: sql.slice(start, i).toUpperCase(), start, end: i });
      continue;
    }
    i += 1;
  }
  return tokens;
}

function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        if (input[i + 1] === quote) i += 1;
        else quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

function unquoteIdent(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/""/g, '"');
  }
  return trimmed;
}

interface BareColumn {
  column: string;
  alias?: string;
  rawAlias?: string;
}

function parseBareColumn(expression: string, csv: ParsedCsv): BareColumn | null {
  let body = expression.trim();
  let alias: string | undefined;
  let rawAlias: string | undefined;
  const aliasMatch = /^(.*?)\s+AS\s+("(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_]*)$/is.exec(body);
  if (aliasMatch) {
    body = aliasMatch[1].trim();
    rawAlias = aliasMatch[2];
    alias = unquoteIdent(aliasMatch[2]);
  }
  const columnMatch = /^(?:(?:"?data"?)\s*\.\s*)?("(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_]*)$/i.exec(body);
  if (!columnMatch) return null;
  const candidate = unquoteIdent(columnMatch[1]);
  const actual = csv.columns.find((c) => c.name.toLowerCase() === candidate.toLowerCase());
  if (!actual) return null;
  return { column: actual.name, alias, rawAlias };
}

export interface NormalizedSqlResult {
  sql: string;
  changed: boolean;
  normalizedDimensions: string[];
}

/**
 * Rewrites simple provider-generated GROUP BY queries so geographic dimensions are
 * grouped by the same trimmed, case-normalized expression used by the local planner.
 * Raw SELECT DISTINCT/list queries are left unchanged so original values are preserved.
 */
export function normalizeGroupedSql(sql: string, csv: ParsedCsv): NormalizedSqlResult {
  const tokens = topLevelTokens(sql);
  if (tokens.length === 0 || tokens[0].word !== "SELECT") {
    return { sql, changed: false, normalizedDimensions: [] };
  }
  if (tokens.some((t) => t.word === "UNION" || t.word === "INTERSECT" || t.word === "EXCEPT")) {
    return { sql, changed: false, normalizedDimensions: [] };
  }
  const selectToken = tokens[0];
  if (tokens[1]?.word === "DISTINCT") {
    return { sql, changed: false, normalizedDimensions: [] };
  }
  const fromToken = tokens.find((t, index) => index > 0 && t.word === "FROM");
  if (!fromToken) return { sql, changed: false, normalizedDimensions: [] };
  const groupToken = tokens.find(
    (t, index) => index > 0 && t.word === "GROUP" && tokens[index + 1]?.word === "BY"
  );
  if (!groupToken) return { sql, changed: false, normalizedDimensions: [] };
  const groupIndex = tokens.indexOf(groupToken);
  const byToken = tokens[groupIndex + 1];
  const groupEndToken = tokens.find(
    (t, index) =>
      index > groupIndex + 1 &&
      ["HAVING", "ORDER", "LIMIT", "OFFSET", "FETCH"].includes(t.word)
  );
  const selectEnd = fromToken.start;
  const groupEnd = groupEndToken?.start ?? sql.length;

  const rawSelect = sql.slice(selectToken.end, selectEnd);
  const rawGroup = sql.slice(byToken.end, groupEnd);
  const selectItems = splitTopLevel(rawSelect);
  const groupItems = splitTopLevel(rawGroup);
  const rewrittenSelectPositions = new Set<number>();
  const normalizedDimensions = new Set<string>();

  const newSelect = selectItems.map((item, index) => {
    const bare = parseBareColumn(item, csv);
    if (!bare || !isGeographicDimensionColumn(bare.column)) return item;
    normalizedDimensions.add(bare.column);
    rewrittenSelectPositions.add(index);
    const outputAlias = bare.alias ?? bare.column;
    return `${normalizedSqlColumn(bare.column)} AS ${quoteIdent(outputAlias)}`;
  });

  const newGroup = groupItems.map((item) => {
    const trimmed = item.trim();
    if (/^\d+$/.test(trimmed)) {
      return rewrittenSelectPositions.has(Number(trimmed) - 1) ? trimmed : item;
    }
    const bare = parseBareColumn(item, csv);
    if (!bare || !isGeographicDimensionColumn(bare.column)) return item;
    normalizedDimensions.add(bare.column);
    return normalizedSqlColumn(bare.column);
  });

  if (normalizedDimensions.size === 0) {
    return { sql, changed: false, normalizedDimensions: [] };
  }

  const withSelect = `${sql.slice(0, selectToken.end)} ${newSelect.join(",")} ${sql.slice(selectEnd)}`;
  // Offsets after the SELECT list are unchanged because only that slice changed,
  // except the group slice length may shift when select list was replaced.
  const selectDelta = withSelect.length - sql.length;
  const groupStart = byToken.end + selectDelta;
  const groupStop = groupEnd + selectDelta;
  const rewritten = `${withSelect.slice(0, groupStart)} ${newGroup.join(",")} ${withSelect.slice(groupStop)}`;
  return {
    sql: rewritten,
    changed: rewritten !== sql,
    normalizedDimensions: [...normalizedDimensions],
  };
}

function selectExpressionForAlias(sql: string, alias: string): string | null {
  const tokens = topLevelTokens(sql);
  if (tokens[0]?.word !== "SELECT") return null;
  const from = tokens.find((t, index) => index > 0 && t.word === "FROM");
  if (!from) return null;
  const items = splitTopLevel(sql.slice(tokens[0].end, from.start));
  for (const item of items) {
    const match = /^(.*?)\s+AS\s+("(?:[^"]|"")*"|[A-Za-z_][A-Za-z0-9_]*)\s*$/is.exec(
      item.trim()
    );
    if (match && unquoteIdent(match[2]).toLowerCase() === alias.toLowerCase()) {
      return match[1].trim();
    }
  }
  return null;
}

/**
 * Classifies a selected SQL measure. Only a plain SUM/COUNT aggregate is additive.
 * COUNT/SUM with DISTINCT, ratios, percentages and mixed arithmetic are not additive.
 */
function classifySqlMeasure(sql: string, alias: string): "additive" | "non-additive" | null {
  const expression = selectExpressionForAlias(sql, alias);
  if (!expression) return null;
  if (/\bDISTINCT\b/i.test(expression)) return "non-additive";
  if (/^(SUM|COUNT)\s*\(\s*(?:\*|[^()]*)\s*\)$/i.test(expression)) return "additive";
  return "non-additive";
}

function pythonMeasureOperator(code: string | undefined): "additive" | "non-additive" | "unknown" {
  if (!code) return "unknown";
  if (/\.(?:mean|median|min|max|std|var|quantile|nunique|unique|count\s*\(\s*[^)]*\)\s*\.\s*nunique)\s*\(/i.test(code)) {
    return "non-additive";
  }
  const aggMatch = /\.agg\s*\(([^()]*)\)/i.exec(code);
  if (aggMatch) {
    const body = aggMatch[1];
    if (/["'](?:sum|count|size)["']/i.test(body) && !/["'](?:mean|median|min|max|std|var|nunique)["']/i.test(body)) {
      return "additive";
    }
    return "non-additive";
  }
  if (/\.(?:sum|count|size)\s*\(/i.test(code)) return "additive";
  return "unknown";
}

function measureOperator(
  sql: string | undefined,
  column: string,
  engine?: "sql" | "python"
): "additive" | "non-additive" | "unknown" {
  if (sql) {
    const sqlOp = classifySqlMeasure(sql, column);
    if (sqlOp !== null) return sqlOp;
  }
  if (engine === "python") {
    const pythonOp = pythonMeasureOperator(sql);
    if (pythonOp !== "unknown") return pythonOp;
  }
  // When code exists but the measure cannot be parsed, do not guess from the alias.
  if (sql) return "unknown";
  if (/^(total|sum|count|n)\b|(?:^|_)(?:total|sum|count)(?:$|_)/i.test(column)) return "additive";
  if (/(avg|mean|average|rate|ratio|percent|pct|percentage|share|proportion|margin|median|min|max|std|variance|iqr|quantile|distinct|unique|nunique|per)/i.test(column)) {
    return "non-additive";
  }
  return "unknown";
}

export interface NormalizedResult {
  result: QueryResult;
  changed: boolean;
  mergedGroups: number;
}

/**
 * Safety net for provider SQL/Python grouped results: merges capitalization/whitespace
 * variants of a geographic dimension for additive measures. It never touches raw
 * distinct/list results, and it refuses to merge averages/min/max without recomputation.
 */
export function normalizeGroupedResult(
  result: QueryResult,
  csv: ParsedCsv,
  options: { code?: string; engine?: "sql" | "python" } = {}
): NormalizedResult {
  if (result.rows.length === 0 || result.columns.length < 2) {
    return { result, changed: false, mergedGroups: 0 };
  }
  const geoColumns = result.columns.filter((name) => {
    const csvColumn = csv.columns.find((c) => c.name.toLowerCase() === name.toLowerCase());
    return isGeographicDimensionColumn(csvColumn?.name ?? name);
  });
  if (geoColumns.length === 0) return { result, changed: false, mergedGroups: 0 };

  const numericColumns = result.columns.filter(
    (name) =>
      !geoColumns.includes(name) &&
      result.rows.some((row) => Number.isFinite(numberOf(row[name])))
  );
  if (numericColumns.length === 0) return { result, changed: false, mergedGroups: 0 };

  const dimensionColumns = result.columns.filter((name) => !numericColumns.includes(name));
  const operators = new Map(
    numericColumns.map(
      (name) => [name, measureOperator(options.code, name, options.engine)] as const
    )
  );

  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of result.rows) {
    const key = dimensionColumns
      .map((name) => `${name}=${normalizedDimensionKey(name, row[name])}`)
      .join("|");
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }

  const hasDuplicates = [...groups.values()].some((rows) => rows.length > 1);
  if (
    hasDuplicates &&
    numericColumns.some((name) => operators.get(name) !== "additive")
  ) {
    return { result, changed: false, mergedGroups: 0 };
  }

  let mergedGroups = 0;
  const rows: Record<string, unknown>[] = [];
  for (const groupRows of groups.values()) {
    if (groupRows.length > 1) mergedGroups += 1;
    const out: Record<string, unknown> = {};
    for (const column of dimensionColumns) {
      const raw = groupRows[0][column];
      out[column] = isGeographicDimensionColumn(column) ? normalizedDimensionDisplay(raw) : raw;
    }
    for (const column of numericColumns) {
      if (groupRows.length === 1) {
        out[column] = groupRows[0][column];
        continue;
      }
      let sum = 0;
      for (const row of groupRows) {
        const value = numberOf(row[column]);
        if (Number.isFinite(value)) sum += value;
      }
      out[column] = Math.round(sum * 1e9) / 1e9;
    }
    rows.push(out);
  }
  const changed = mergedGroups > 0 || rows.some((row, index) =>
    dimensionColumns.some(
      (column) =>
        isGeographicDimensionColumn(column) &&
        row[column] !== result.rows[index][column]
    )
  );
  return { result: changed ? { columns: result.columns, rows } : result, changed, mergedGroups };
}

/** True when provider code produces grouped rows rather than raw distinct/list values. */
export function isGroupedQuery(code: string, engine: "sql" | "python"): boolean {
  if (engine === "sql") {
    return /\bGROUP\s+BY\b/i.test(code) && !/^\s*SELECT\s+DISTINCT\b/i.test(code);
  }
  return /\.groupby\s*\(/i.test(code);
}
