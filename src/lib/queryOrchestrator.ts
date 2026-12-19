import type { ParsedCsv } from "./csv";
import { buildSchemaDescription } from "./schema";
import { validateSql } from "./sqlValidator";
import { validatePythonCode } from "./pythonValidator";
import type { Engine, HistoryTurn, PreviousAttempt } from "./llm";
import type { QueryResult } from "./duckdb";
import type { ProviderId } from "./providers";
import type { LocalPlan } from "./localAnalytics";
import { describeActionableSqlError, repairSqlConversion } from "./sqlRecovery";
import {
  isGroupedQuery,
  normalizeGroupedResult,
  normalizeGroupedSql,
} from "./analyticalNormalization";

import type { ChartConfig } from "./llm";
import type { SafeAggregateProvenance } from "./dashboardTypes";

export type OrchestratorStage =
  | "generating-sql"
  | "validating"
  | "loading-python"
  | "computing-stats"
  | "running-query"
  | "done"
  | "error";

export interface OrchestratorUpdate {
  stage: OrchestratorStage;
  sql?: string;
  engine?: Engine;
  explanation?: string;
  chart?: ChartConfig | null;
  /** Which provider actually answered this step — may change between the routing call and (for insights) the narration call if server-side fallback (Phase 30) kicked in on either. */
  provider?: ProviderId;
  result?: QueryResult;
  narrative?: string;
  statsSummary?: string;
  error?: string;
  attemptsUsed?: number;
  /** Whether this turn used an external provider or deterministic local logic. */
  origin?: "provider" | "local";
  /** Safe additive provenance for deterministic local SQL group results. */
  aggregate?: SafeAggregateProvenance;
}

export interface OrchestratorDeps {
  generateQuery: (
    question: string,
    schemaDescription: string,
    previousAttempt: PreviousAttempt | null,
    history: HistoryTurn[]
  ) => Promise<{ engine: Engine; code: string; explanation?: string; chart?: ChartConfig | null; provider: ProviderId }>;
  runSql: (sql: string) => Promise<QueryResult>;
  runPython: (code: string) => Promise<QueryResult>;
  isDataFrameLoaded: () => boolean;
  loadDataFrame: () => Promise<void>;
  /** Runs the fixed battery of real DuckDB stat queries and formats them for the narration prompt. */
  computeStatsSummary: () => Promise<string>;
  /** Narrates a question against an already-computed stats summary — never invents numbers. */
  narrate: (question: string, statsSummary: string) => Promise<{ narrative: string; provider: ProviderId }>;
  /** Purely local/synchronous — no network call, no model, just templated real schema facts. */
  buildMetaAnswer: () => string;
  /** Optional deterministic planner (geography info, normalized distinct, safe grouping SQL). */
  planLocal?: (question: string) => Promise<LocalPlan | null>;
}

// 1 initial attempt + 2 self-correction retries, per the build blueprint.
export const MAX_ATTEMPTS = 3;

/**
 * Pure orchestration of one question's full lifecycle: generate code, route
 * to the right validator, execute, and retry with error context on failure.
 * Takes its side effects (LLM call, SQL/Python execution) as injected
 * dependencies specifically so this can be unit-tested with mocks instead
 * of needing a real browser, DuckDB-WASM, Pyodide, or network access.
 *
 * Yields incremental updates as an async generator so callers (like the
 * useAskQuestion hook) can map each step directly onto UI state without
 * this function knowing anything about React.
 */
export async function* runQueryWithRetries(
  question: string,
  csvData: ParsedCsv,
  history: HistoryTurn[],
  deps: OrchestratorDeps
): AsyncGenerator<OrchestratorUpdate> {
  const schemaDescription = buildSchemaDescription(csvData);
  let previousAttempt: PreviousAttempt | null = null;

  if (deps.planLocal) {
    let local: LocalPlan | null = null;
    try {
      local = await deps.planLocal(question);
    } catch {
      local = null;
    }
    if (local) {
      if (local.engine === "meta") {
        yield {
          stage: "done",
          engine: "meta",
          narrative: local.narrative,
          explanation: local.explanation,
          origin: "local",
          attemptsUsed: 0,
        };
        return;
      }
      if (local.engine === "python") {
        yield {
          stage: "validating",
          sql: local.code,
          engine: "python",
          explanation: local.explanation,
          chart: local.chart ?? null,
          origin: "local",
        };
        const validation = validatePythonCode(local.code);
        if (!validation.valid) {
          yield {
            stage: "error",
            error: `Local Python was rejected: ${validation.reason ?? "invalid Python"}`,
            origin: "local",
            attemptsUsed: 0,
          };
          return;
        }
        try {
          if (!deps.isDataFrameLoaded()) {
            yield { stage: "loading-python", origin: "local" };
            await deps.loadDataFrame();
          }
          yield { stage: "running-query", origin: "local" };
          const result = await deps.runPython(local.code);
          yield {
            stage: "done",
            result,
            explanation: local.explanation,
            chart: local.chart ?? null,
            narrative: local.narrative,
            origin: "local",
            attemptsUsed: 0,
          };
        } catch (err) {
          yield {
            stage: "error",
            error: `Local Python failed: ${err instanceof Error ? err.message : String(err)}`,
            origin: "local",
            attemptsUsed: 0,
          };
        }
        return;
      }
      yield {
        stage: "validating",
        sql: local.code,
        engine: "sql",
        explanation: local.explanation,
        chart: local.chart ?? null,
        origin: "local",
      };
      const validation = validateSql(local.code, csvData);
      if (!validation.valid) {
        yield {
          stage: "error",
          error: `Local query was rejected: ${validation.reason ?? "invalid SQL"}`,
          origin: "local",
          attemptsUsed: 0,
        };
        return;
      }
      yield { stage: "running-query", sql: validation.sql, origin: "local" };
      try {
        const result = await deps.runSql(validation.sql);
        yield {
          stage: "done",
          result,
          explanation: local.explanation,
          chart: local.chart ?? null,
          narrative: local.narrative,
          origin: "local",
          ...(local.aggregate ? { aggregate: local.aggregate } : {}),
          attemptsUsed: 0,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Query execution failed.";
        yield {
          stage: "error",
          error: describeActionableSqlError(csvData, message),
          origin: "local",
          attemptsUsed: 0,
        };
      }
      return;
    }
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    yield { stage: "generating-sql" };

    let engine: Engine;
    let code: string;
    let explanation: string | undefined;
    let chart: ChartConfig | null | undefined;
    let routingProvider: ProviderId;
    try {
      const generated = await deps.generateQuery(question, schemaDescription, previousAttempt, history);
      engine = generated.engine;
      code = generated.code;
      explanation = generated.explanation;
      chart = generated.chart;
      routingProvider = generated.provider;
    } catch (err) {
      // A failure to even reach the LLM isn't something retrying will fix —
      // fail immediately rather than burning more calls on a problem that
      // won't self-correct.
      yield { stage: "error", error: err instanceof Error ? err.message : "Failed to reach the LLM." };
      return;
    }

    yield { stage: "validating", sql: code, engine, explanation, chart, provider: routingProvider };

    if (engine === "meta") {
      // Fully synchronous and local — nothing to await, nothing that can fail.
      const narrative = deps.buildMetaAnswer();
      yield { stage: "done", narrative, attemptsUsed: attempt };
      return;
    }

    if (engine === "insights") {
      yield { stage: "computing-stats", engine };
      let statsSummary: string;
      try {
        statsSummary = await deps.computeStatsSummary();
      } catch (err) {
        yield {
          stage: "error",
          error: `Couldn't compute dataset statistics: ${err instanceof Error ? err.message : String(err)}`,
        };
        return;
      }

      yield { stage: "running-query" };
      try {
        const narrated = await deps.narrate(question, statsSummary);
        // The narration call is a SEPARATE LLM call from routing — it may
        // have landed on a different provider if fallback kicked in on
        // this step specifically, so this deliberately overwrites the
        // routing provider with whichever one actually wrote the visible text.
        yield {
          stage: "done",
          narrative: narrated.narrative,
          statsSummary,
          provider: narrated.provider,
          attemptsUsed: attempt,
        };
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Narration failed.";
        if (attempt < MAX_ATTEMPTS) {
          previousAttempt = { engine, code: "", error: message };
          continue;
        }
        yield {
          stage: "error",
          error: `Couldn't generate an insight after ${MAX_ATTEMPTS} attempts. Last error: ${message}`,
        };
        return;
      }
    }

    if (engine === "sql") {
      const validation = validateSql(code, csvData);
      if (!validation.valid) {
        const reason = validation.reason ?? "Query was rejected for safety reasons.";
        if (attempt < MAX_ATTEMPTS) {
          previousAttempt = { engine, code, error: reason };
          continue;
        }
        yield {
          stage: "error",
          error: `Couldn't find a safe, working query after ${MAX_ATTEMPTS} attempts. Last issue: ${reason}`,
        };
        return;
      }

      let executableSql = validation.sql;
      const groupedSql = normalizeGroupedSql(executableSql, csvData);
      if (groupedSql.changed) {
        const normalizedValidation = validateSql(groupedSql.sql, csvData);
        if (normalizedValidation.valid) executableSql = normalizedValidation.sql;
      }
      yield { stage: "running-query", sql: executableSql };
      try {
        let result: QueryResult;
        try {
          result = await deps.runSql(executableSql);
        } catch (firstError) {
          const firstMessage = firstError instanceof Error ? firstError.message : "Query execution failed.";
          const repair = repairSqlConversion(executableSql, csvData, firstMessage);
          if (!repair.repaired) throw firstError;
          executableSql = repair.sql;
          yield { stage: "running-query", sql: executableSql };
          result = await deps.runSql(executableSql);
          const normalizedResult = isGroupedQuery(executableSql, "sql")
            ? normalizeGroupedResult(result, csvData, { code: executableSql, engine: "sql" }).result
            : result;
          yield { stage: "done", result: normalizedResult, attemptsUsed: attempt, sql: executableSql };
          return;
        }
        const finalResult = isGroupedQuery(executableSql, "sql")
          ? normalizeGroupedResult(result, csvData, { code: executableSql, engine: "sql" }).result
          : result;
        yield { stage: "done", result: finalResult, attemptsUsed: attempt };
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Query execution failed.";
        const actionable = describeActionableSqlError(csvData, message);
        if (attempt < MAX_ATTEMPTS) {
          previousAttempt = { engine, code, error: actionable };
          continue;
        }
        yield {
          stage: "error",
          error: `Couldn't find a working query after ${MAX_ATTEMPTS} attempts. ${actionable}`,
        };
        return;
      }
    } else {
      const validation = validatePythonCode(code);
      if (!validation.valid) {
        const reason = validation.reason ?? "Code was rejected for safety reasons.";
        if (attempt < MAX_ATTEMPTS) {
          previousAttempt = { engine, code, error: reason };
          continue;
        }
        yield {
          stage: "error",
          error: `Couldn't find safe, working Python code after ${MAX_ATTEMPTS} attempts. Last issue: ${reason}`,
        };
        return;
      }

      try {
        if (!deps.isDataFrameLoaded()) {
          yield { stage: "loading-python" };
          await deps.loadDataFrame();
        }
        yield { stage: "running-query" };
        const result = await deps.runPython(code);
        const finalResult = isGroupedQuery(code, "python")
          ? normalizeGroupedResult(result, csvData, { code, engine: "python" }).result
          : result;
        yield { stage: "done", result: finalResult, attemptsUsed: attempt };
        return;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Python execution failed.";
        if (attempt < MAX_ATTEMPTS) {
          previousAttempt = { engine, code, error: message };
          continue;
        }
        yield {
          stage: "error",
          error: `Couldn't get working Python code after ${MAX_ATTEMPTS} attempts. Last error: ${message}`,
        };
        return;
      }
    }
  }
}
