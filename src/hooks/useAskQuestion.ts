import { useCallback, useState, useRef, useLayoutEffect, useEffect } from "react";
import type { ParsedCsv } from "../lib/csv";
import { generateQuery, generateInsight, generateAnswerSummary, type Engine, type HistoryTurn, type ChartConfig } from "../lib/llm";
import { saveHistoryEntry } from "../lib/history";
import { runQuery, type QueryResult } from "../lib/duckdb";
import {
  computeDatasetSummary,
  formatDatasetSummaryForPrompt,
  findMentionedColumns,
} from "../lib/datasetSummary";
import { buildMetaAnswer } from "../lib/metaAnswer";
import {
  loadDatasetIntoDataframe,
  runPythonCode,
  isDataFrameLoaded,
  resetPythonState,
} from "../lib/pyodide";
import { HIDDEN_RESULT_SUMMARY, summarizeResultForHistory, localResultSummary } from "../lib/schema";
import { runQueryWithRetries, type OrchestratorStage } from "../lib/queryOrchestrator";
import { DEFAULT_PROVIDER, isProviderId, type ProviderId } from "../lib/providers";
import { createAnswerCache } from "../lib/answerCache";
import { localizedTweak, type ChartTypeOverride, type SortOverride } from "../lib/chartTweaks";
import { useAuth } from "../contexts/AuthContext";
import { resolveResponseLanguage, type LanguageSetting } from "../lib/language";
import { buildLocalPlan } from "../lib/localAnalytics";
import type { SafeAggregateProvenance } from "../lib/dashboardTypes";

export type AskStage = OrchestratorStage;

// How many prior turns get sent to the model as conversation context.
const MAX_HISTORY_TURNS = 3;

// Minimum gap enforced between two asks, client-side.
const COOLDOWN_MS = 3000;

const PROVIDER_STORAGE_KEY = "ai-data-analyst:provider";

function loadStoredProvider(): ProviderId {
  if (typeof window === "undefined") return DEFAULT_PROVIDER;
  try {
    const stored = window.localStorage.getItem(PROVIDER_STORAGE_KEY);
    return isProviderId(stored) ? stored : DEFAULT_PROVIDER;
  } catch {
    return DEFAULT_PROVIDER;
  }
}

let nextTurnId = 1;

export interface DisplayOverride {
  chartType?: ChartTypeOverride;
  sort?: SortOverride;
}

export interface ConversationTurn {
  id: number;
  stage: AskStage;
  question: string;
  sql: string | null;
  engine: Engine | null;
  provider: ProviderId;
  result: QueryResult | null;
  explanation?: string | null;
  chart?: ChartConfig | null;
  narrative: string | null;
  statsSummary: string | null;
  error: string | null;
  attemptsUsed: number;
  /** Phase 29 — a pure display tweak layered on top of this turn's real result. */
  displayOverride: DisplayOverride | null;
  /** 1-2 sentence caption generated AFTER the real result exists, from the real numbers only. */
  summary: string | null;
  /** Deterministic local handling vs external provider attribution. */
  origin?: "provider" | "local";
  /** Safe additive provenance for deterministic local SQL group results. */
  aggregate?: SafeAggregateProvenance | null;
}

export interface AskOptions {
  /** When false, computed result previews are not sent to the caption endpoint. */
  allowResultSharing?: boolean;
  /** Interface/response language preference. "auto" detects the question language. */
  responseLanguage?: LanguageSetting;
}

function updateTurn(
  turns: ConversationTurn[],
  id: number,
  patch: Partial<ConversationTurn>
): ConversationTurn[] {
  return turns.map((t) => (t.id === id ? { ...t, ...patch } : t));
}

export function useAskQuestion(
  csvData: ParsedCsv | null,
  file: File | null,
  options: AskOptions = {}
) {
  const allowResultSharing = options.allowResultSharing ?? true;
  const responseLanguageSetting = options.responseLanguage ?? "auto";
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [provider, setProviderState] = useState<ProviderId>(loadStoredProvider);
  const [cache] = useState(createAnswerCache);
  const { user } = useAuth();
  const pendingTweak = useRef(0);
  const generation = useRef(0);
  useLayoutEffect(() => () => { pendingTweak.current++; }, [csvData,file,user,allowResultSharing]);
  useLayoutEffect(() => {
    return () => {
      generation.current += 1;
    };
  }, [csvData, file]);
  useEffect(() => {
    cache.clear();
  }, [responseLanguageSetting, cache]);

  const setProvider = useCallback((next: ProviderId) => {
    setProviderState(next);
    try {
      window.localStorage.setItem(PROVIDER_STORAGE_KEY, next);
    } catch {
      // Best-effort persistence only.
    }
  }, []);

  const isBusy = turns.length > 0 && !["done", "error"].includes(turns[turns.length - 1].stage);

  const executeTurn = useCallback(
    async (startTurn: ConversationTurn, pushNew: boolean, excludeFromHistoryId: number | null) => {
      if (!csvData || !file) return;

      setTurns((prev) => (pushNew ? [...prev, startTurn] : updateTurn(prev, startTurn.id, startTurn)));

      const history: HistoryTurn[] = turns
        .filter(
          (t) =>
            t.id !== excludeFromHistoryId && t.stage === "done" && t.engine && (t.result || t.narrative)
        )
        .slice(-MAX_HISTORY_TURNS)
        .map((t) => ({
          question: t.question,
          engine: t.engine as Engine,
          code: t.sql ?? "",
          resultSummary: !allowResultSharing
            ? HIDDEN_RESULT_SUMMARY
            : t.engine === "insights" || t.engine === "meta"
              ? (t.narrative as string)
              : summarizeResultForHistory(t.result as QueryResult),
        }));

      const question = startTurn.question;
      const runGeneration = generation.current;
      const isStale = () => generation.current !== runGeneration;
      const cancelled = () => new Promise<never>((_, reject) => reject(new Error("Cancelled")));

      const generator = runQueryWithRetries(question, csvData, history, {
        generateQuery: (q, s, p, h) =>
          isStale()
            ? cancelled()
            : generateQuery(q, s, p, h, provider, resolveResponseLanguage(responseLanguageSetting, q)),
        runSql: (sql) => (isStale() ? cancelled() : runQuery(sql)),
        runPython: (code) => (isStale() ? cancelled() : runPythonCode(code)),
        isDataFrameLoaded: () => isDataFrameLoaded(csvData),
        loadDataFrame: () => (isStale() ? cancelled() : loadDatasetIntoDataframe(csvData)),
        computeStatsSummary: async () => {
          const onlyColumns = findMentionedColumns(question, csvData);
          const summary = await computeDatasetSummary(csvData, runQuery, { onlyColumns });
          return formatDatasetSummaryForPrompt(summary);
        },
        narrate: (q, statsSummary) =>
          generateInsight(
            q,
            statsSummary,
            provider,
            resolveResponseLanguage(responseLanguageSetting, q)
          ),
        buildMetaAnswer: () => buildMetaAnswer(csvData, question),
        planLocal: (q) =>
          buildLocalPlan(csvData, q, resolveResponseLanguage(responseLanguageSetting, q)),
      });

      let merged: ConversationTurn = startTurn;
      for await (const update of generator) {
        if (isStale()) break;
        merged = { ...merged, ...update };
        setTurns((prev) => updateTurn(prev, startTurn.id, update));
        if (update.stage === "done") {
          cache.set(question, provider, {
            engine: merged.engine as Engine,
            sql: merged.sql,
            result: merged.result,
            narrative: merged.narrative,
            statsSummary: merged.statsSummary,
            attemptsUsed: merged.attemptsUsed,
            actualProvider: merged.provider ?? provider,
            origin: merged.origin,
            aggregate: merged.aggregate ?? null,
          });

          if (merged.origin === "local") {
            const localSummary = merged.explanation ?? null;
            if (localSummary) setTurns((prev) => updateTurn(prev, startTurn.id, { summary: localSummary }));
            if (user) {
              saveHistoryEntry({
                userId: user.id,
                datasetName: file?.name ?? "unknown dataset",
                question,
                engine: merged.engine as Engine,
                code: merged.sql,
                resultSummary: allowResultSharing
                  ? merged.narrative ?? merged.explanation ?? ""
                  : HIDDEN_RESULT_SUMMARY,
                answerSummary: allowResultSharing ? localSummary : null,
              });
            }
            continue;
          }

          const engineForSummary = merged.engine;
          const resultText =
            engineForSummary === "insights" || engineForSummary === "meta"
              ? merged.narrative
              : merged.result
                ? summarizeResultForHistory(merged.result)
                : null;
          if (engineForSummary && resultText && !merged.error) {
            const localCaption =
              (engineForSummary === "sql" || engineForSummary === "python") && merged.result
                ? localResultSummary(merged.result)
                : null;

            const finishWithSummary = (summary: string | null) => {
              if (isStale()) return;
              if (summary) setTurns((prev) => updateTurn(prev, startTurn.id, { summary }));
              if (user) {
                saveHistoryEntry({
                  userId: user.id,
                  datasetName: file?.name ?? "unknown dataset",
                  question,
                  engine: engineForSummary,
                  code: merged.sql,
                  resultSummary: allowResultSharing ? resultText : HIDDEN_RESULT_SUMMARY,
                  answerSummary: allowResultSharing ? summary : null,
                });
              }
            };

            if (localCaption) {
              finishWithSummary(localCaption);
            } else if (allowResultSharing) {
              generateAnswerSummary(
                question,
                resultText,
                merged.provider ?? provider,
                resolveResponseLanguage(responseLanguageSetting, question)
              ).then(finishWithSummary);
            } else {
              finishWithSummary(null);
            }
          }
        }
      }
      if (isStale()) return;
    },
    [csvData, file, turns, provider, cache, user, allowResultSharing, responseLanguageSetting]
  );

  const ask = useCallback(
    async (question: string) => {
      if (!csvData || !file || !question.trim() || isBusy) return;

      const lastAnswerTurn = [...turns].reverse().find((t) => t.stage === "done" && t.result);
      if (lastAnswerTurn) {
        const request = ++pendingTweak.current;
        const tweak = await localizedTweak(question);
        if (pendingTweak.current !== request) return;
        if (tweak) {
          const id = nextTurnId++;
          setTurns((prev) => [
            ...prev,
            {
              ...lastAnswerTurn,
              id,
              question,
              displayOverride: { ...lastAnswerTurn.displayOverride, ...tweak },
            },
          ]);
          return;
        }
      }

      const cached = cache.get(question, provider);
      if (cached) {
        const askGeneration = generation.current;
        const id = nextTurnId++;
        setTurns((prev) => [
          ...prev,
          {
            id,
            stage: "done",
            question,
            error: null,
            displayOverride: null,
            summary: null,
            engine: cached.engine,
            sql: cached.sql,
            result: cached.result,
            narrative: cached.narrative,
            statsSummary: cached.statsSummary,
            attemptsUsed: cached.attemptsUsed,
            provider: cached.actualProvider,
            origin: cached.origin,
            aggregate: cached.aggregate ?? null,
          },
        ]);
        if (cached.origin === "local") {
          return;
        }
        const resultText =
          cached.engine === "insights" || cached.engine === "meta"
            ? cached.narrative
            : cached.result
              ? summarizeResultForHistory(cached.result)
              : null;
        if (resultText) {
          const localCaption =
            (cached.engine === "sql" || cached.engine === "python") && cached.result
              ? localResultSummary(cached.result)
              : null;
          const finishWithSummary = (summary: string | null) => {
            if (generation.current !== askGeneration) return;
            if (summary) setTurns((prev) => updateTurn(prev, id, { summary }));
            if (user) {
              saveHistoryEntry({
                userId: user.id,
                datasetName: file?.name ?? "unknown dataset",
                question,
                engine: cached.engine,
                code: cached.sql,
                resultSummary: allowResultSharing ? resultText : HIDDEN_RESULT_SUMMARY,
                answerSummary: allowResultSharing ? summary : null,
              });
            }
          };
          if (localCaption) {
            finishWithSummary(localCaption);
          } else if (allowResultSharing) {
            generateAnswerSummary(
              question,
              resultText,
              cached.actualProvider ?? provider,
              resolveResponseLanguage(responseLanguageSetting, question)
            ).then(finishWithSummary);
          } else {
            finishWithSummary(null);
          }
        }
        return;
      }

      if (Date.now() < cooldownUntil) return; // still cooling down
      setCooldownUntil(Date.now() + COOLDOWN_MS);

      const id = nextTurnId++;
      const newTurn: ConversationTurn = {
        id,
        stage: "generating-sql",
        question,
        sql: null,
        engine: null,
        provider,
        result: null,
        explanation: null,
        chart: null,
        narrative: null,
        statsSummary: null,
        error: null,
        attemptsUsed: 0,
        displayOverride: null,
        summary: null,
      };

      await executeTurn(newTurn, true, null);
    },
    [csvData, file, isBusy, turns, cooldownUntil, provider, cache, executeTurn, user, allowResultSharing, responseLanguageSetting]
  );

  const regenerate = useCallback(
    async (turnId: number) => {
      if (!csvData || !file || isBusy) return;
      const target = turns.find((t) => t.id === turnId);
      if (!target) return;

      if (Date.now() < cooldownUntil) return;
      setCooldownUntil(Date.now() + COOLDOWN_MS);

      pendingTweak.current++;
      generation.current += 1;
      const resetTurn: ConversationTurn = {
        ...target,
        stage: "generating-sql",
        sql: null,
        engine: null,
        result: null,
        narrative: null,
        statsSummary: null,
        error: null,
        attemptsUsed: 0,
        displayOverride: null,
        summary: null,
      };

      await executeTurn(resetTurn, false, turnId);
    },
    [csvData, file, isBusy, turns, cooldownUntil, executeTurn]
  );

  const reset = useCallback(() => {
    pendingTweak.current++;
    generation.current += 1;
    setTurns([]);
    resetPythonState();
    cache.clear();
  }, [cache]);

  return { turns, isBusy, ask, regenerate, reset, cooldownUntil, provider, setProvider };
}
