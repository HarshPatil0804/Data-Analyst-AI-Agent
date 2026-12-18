import type { AsyncDuckDB } from "@duckdb/duckdb-wasm";
import { DataType } from "apache-arrow";
import type { Field } from "apache-arrow";
import type { ParsedCsv } from "./csv.js";
import { toEngineCsv } from "./datasetNormalization.js";

export interface QueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
}

export class SqlExecutionError extends Error {}

export const MAX_RESULT_ROWS = 5000;
const QUERY_TIMEOUT_MS = 15_000;

let dbSingleton: AsyncDuckDB | null = null;
let dbInitPromise: Promise<AsyncDuckDB> | null = null;
let latestLoadId = 0;

/**
 * Lazily initializes a single shared AsyncDuckDB instance for the whole app.
 * Both @duckdb/duckdb-wasm and apache-arrow are dynamically imported here
 * (not at module top-level) so their JS glue code isn't part of the initial
 * page bundle.
 */
async function getDb(): Promise<AsyncDuckDB> {
  if (dbSingleton) return dbSingleton;
  if (dbInitPromise) return dbInitPromise;

  dbInitPromise = (async () => {
    const duckdb = await import("@duckdb/duckdb-wasm");
    const bundles = duckdb.getJsDelivrBundles();
    const bundle = await duckdb.selectBundle(bundles);

    const workerUrl = URL.createObjectURL(
      new Blob([`importScripts("${bundle.mainWorker}");`], {
        type: "text/javascript",
      })
    );

    const worker = new Worker(workerUrl);
    const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
    const db = new duckdb.AsyncDuckDB(logger, worker);
    await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
    URL.revokeObjectURL(workerUrl);

    dbSingleton = db;
    return db;
  })().catch((err) => {
    dbInitPromise = null;
    throw err;
  });

  return dbInitPromise;
}

/** Terminates the shared DuckDB worker and allows a clean re-initialization. */
export async function resetDuckDb(): Promise<void> {
  const db = dbSingleton;
  dbSingleton = null;
  dbInitPromise = null;
  latestLoadId += 1;
  if (db) {
    try {
      await db.terminate();
    } catch {
      // Already torn down.
    }
  }
}

/**
 * Registers a parsed dataset as a queryable table. Every format (CSV, XLSX,
 * XLS, JSON) goes through the app's own parser and normalized representation
 * first — Excel/JSON bytes are never handed to DuckDB's CSV reader. Silent
 * parsing options (ignore_errors, null_padding) are off so bad rows surface
 * as errors instead of disappearing. A newer upload supersedes an older one.
 */
export async function loadDatasetAsTable(parsed: ParsedCsv, tableName: string): Promise<void> {
  const loadId = ++latestLoadId;
  const db = await getDb();
  const csvText = toEngineCsv(parsed);
  const virtualFileName = `${tableName}_${loadId}.csv`;

  await db.registerFileText(virtualFileName, csvText);

  const conn = await db.connect();
  try {
    if (loadId !== latestLoadId) return; // stale upload — do not overwrite newer data
    await conn.query(
      `CREATE OR REPLACE TABLE ${quoteIdent(tableName)} AS
       SELECT * FROM read_csv_auto('${virtualFileName}', header=true, ignore_errors=false, null_padding=false, sample_size=-1)`
    );
  } catch (err) {
    throw new SqlExecutionError(
      `DuckDB couldn't load this dataset: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    try {
      await conn.close();
    } catch {
      // Connection may already be dead on timeout.
    }
    try {
      await db.dropFile(virtualFileName);
    } catch {
      // Best-effort cleanup.
    }
  }
}

export async function runQuery(sql: string): Promise<QueryResult> {
  const db = await getDb();
  const conn = await db.connect();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new SqlExecutionError(`Query timed out after ${QUERY_TIMEOUT_MS / 1000}s.`));
      }, QUERY_TIMEOUT_MS);
    });

    const result = await Promise.race([conn.query(sql), timeoutPromise]);
    const fields = result.schema.fields;
    const columns = fields.map((f) => f.name);
    const rows = result
      .toArray()
      .slice(0, MAX_RESULT_ROWS)
      .map((row) => serializeRow(row.toJSON(), fields));
    return { columns, rows };
  } catch (err) {
    if (err instanceof SqlExecutionError) throw err;
    throw new SqlExecutionError(err instanceof Error ? err.message : String(err));
  } finally {
    if (timer) clearTimeout(timer);
    if (timedOut) {
      // A hung DuckDB worker cannot be reused safely — tear it down so the
      // next question starts from a fresh instance.
      try {
        conn.close();
      } catch {
        // ignore
      }
      await resetDuckDb();
    } else {
      try {
        await conn.close();
      } catch {
        // ignore
      }
    }
  }
}

// Arrow can return BigInt (int64), raw epoch numbers/Date objects for
// date/timestamp columns, and other non-JSON-safe types. Normalize them
// using the actual Arrow field type (not just runtime typeof) so, e.g.,
// a DATE column reliably renders as "2025-01-05" instead of a raw epoch
// number like 1736035200000.
function serializeRow(
  row: Record<string, unknown>,
  fields: Field[]
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const col = field.name;
    const value = row[col];

    if (value === null || value === undefined) {
      out[col] = value;
    } else if (DataType.isDate(field.type) || DataType.isTimestamp(field.type)) {
      const asDate = value instanceof Date ? value : new Date(Number(value));
      out[col] = DataType.isDate(field.type)
        ? asDate.toISOString().slice(0, 10)
        : asDate.toISOString().replace("T", " ").slice(0, 19);
    } else if (DataType.isDecimal(field.type) && value instanceof Uint32Array) {
      out[col] = arrowDecimal(value, field.type.scale);
    } else if (typeof value === "bigint") {
      out[col] = Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
    } else if (value instanceof Date) {
      out[col] = value.toISOString().slice(0, 10);
    } else {
      out[col] = value;
    }
  }
  return out;
}

// Basic identifier quoting so table/column names with odd characters or
// Unicode don't break a query.
export function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

// DuckDB SUM(integer) returns a signed 128-bit Arrow Decimal. Read its
// little-endian words without passing through a lossy floating-point cast.
export function arrowDecimal(words: Uint32Array, scale: number): string | number {
  let raw = 0n;
  for (let i = words.length - 1; i >= 0; i--) raw = (raw << 32n) | BigInt(words[i]);
  const signed = BigInt.asIntN(words.length * 32, raw);
  if (!scale && Number.isSafeInteger(Number(signed))) return Number(signed);
  const digits = (signed < 0n ? -signed : signed).toString().padStart(scale + 1, "0");
  const sign = signed < 0n ? "-" : "";
  if (scale <= 0) return sign + digits + "0".repeat(-scale);
  return sign + digits.slice(0, -scale) + "." + digits.slice(-scale);
}
