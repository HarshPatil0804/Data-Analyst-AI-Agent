import { isProviderId, DEFAULT_PROVIDER, type ProviderId } from "./providers.js";
import { validateChartConfig } from "./chartConfig.js";
import type { LanguageCode } from "./languageTypes.js";

export class LlmError extends Error {}

export type Engine = "sql" | "python" | "insights" | "meta";

export interface PreviousAttempt {
  engine: Engine;
  code: string;
  error: string;
}

export interface HistoryTurn {
  question: string;
  engine: Engine;
  code: string;
  resultSummary: string;
}

export interface ChartConfig {
  type: typeof import("./chartConfig.js").ALLOWED_CHART_TYPES[number];
  title: string;
  xAxis?: string;
  yAxis?: string;
}

export interface GeneratedQuery {
  engine: Engine;
  code: string;
  explanation?: string;
  chart?: ChartConfig | null;
  /** Which provider actually answered — may differ from what was requested if server-side fallback (Phase 30) kicked in. */
  provider: ProviderId;
}

interface GenerateQueryResponse {
  engine?: string;
  code?: string;
  explanation?: string;
  chart?: unknown;
  error?: string;
  provider?: string;
}

export async function generateQuery(
  question: string,
  schemaDescription: string,
  previousAttempt?: PreviousAttempt | null,
  history?: HistoryTurn[],
  provider?: string,
  responseLanguage: LanguageCode = "en"
): Promise<GeneratedQuery> {
  let res: Response;
  try {
    res = await fetch("/api/generate-query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        schemaDescription,
        previousAttempt: previousAttempt ?? null,
        history: history ?? [],
        provider,
        responseLanguage,
      }),
    });
  } catch {
    throw new LlmError(
      "Couldn't reach the server. If you're running locally, make sure you started this with `vercel dev`, not `npm run dev` — plain Vite doesn't run the /api function."
    );
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new LlmError(
      "Got a non-JSON response from /api/generate-query — the API route isn't actually running. " +
        "If you're developing locally, this almost always means you started the app with `npm run dev` " +
        "instead of `vercel dev`. Plain Vite doesn't serve the /api function and silently falls back to " +
        "the HTML page instead. Stop the current server and run `vercel dev`."
    );
  }

  let data: GenerateQueryResponse;
  try {
    data = await res.json();
  } catch {
    throw new LlmError("Server returned a response that claimed to be JSON but wasn't.");
  }

  if (!res.ok || data.error) {
    throw new LlmError(data.error ?? `Request failed (${res.status}).`);
  }
  if (data.engine !== "sql" && data.engine !== "python" && data.engine !== "insights" && data.engine !== "meta") {
    throw new LlmError(`Server returned an unrecognized engine: ${data.engine}.`);
  }
  // Only sql/python need actual code — insights and meta run no code at all.
  if (data.engine !== "insights" && data.engine !== "meta" && !data.code) {
    throw new LlmError("Server didn't return any code.");
  }
  return {
    engine: data.engine,
    code: data.code ?? "",
    explanation: data.explanation,
    // Treat model-generated chart config as untrusted: unsupported types and
    // invalid shapes are rejected before they reach the renderer.
    chart: validateChartConfig(data.chart),
    provider: isProviderId(data.provider) ? data.provider : DEFAULT_PROVIDER,
  };
}

interface GenerateInsightResponse {
  narrative?: string;
  error?: string;
  provider?: string;
}

export interface GeneratedInsight {
  narrative: string;
  provider: ProviderId;
}

export async function generateInsight(
  question: string,
  statsSummary: string,
  provider?: string,
  responseLanguage: LanguageCode = "en"
): Promise<GeneratedInsight> {
  let res: Response;
  try {
    res = await fetch("/api/generate-insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, statsSummary, provider, responseLanguage }),
    });
  } catch {
    throw new LlmError(
      "Couldn't reach the server. If you're running locally, make sure you started this with `vercel dev`, not `npm run dev` — plain Vite doesn't run the /api function."
    );
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new LlmError(
      "Got a non-JSON response from /api/generate-insights — the API route isn't actually running. " +
        "Make sure you started this with `vercel dev`, not `npm run dev`."
    );
  }

  let data: GenerateInsightResponse;
  try {
    data = await res.json();
  } catch {
    throw new LlmError("Server returned a response that claimed to be JSON but wasn't.");
  }

  if (!res.ok || data.error) {
    throw new LlmError(data.error ?? `Request failed (${res.status}).`);
  }
  if (!data.narrative) {
    throw new LlmError("Server didn't return a narrative.");
  }
  return {
    narrative: data.narrative,
    provider: isProviderId(data.provider) ? data.provider : DEFAULT_PROVIDER,
  };
}

interface GenerateAnswerSummaryResponse {
  summary?: string;
  error?: string;
  provider?: string;
}

// Deliberately swallows every failure and returns null instead of throwing.
// This is a cosmetic caption under an already-successful answer — a flaky
// provider, a bad JSON parse, or a network hiccup here should never surface
// as an error to the user or block the real result they already have.
export async function generateAnswerSummary(
  question: string,
  resultSummary: string,
  provider?: string,
  responseLanguage: LanguageCode = "en"
): Promise<string | null> {
  try {
    const res = await fetch("/api/generate-answer-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, resultSummary, provider, responseLanguage }),
    });

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) return null;

    const data: GenerateAnswerSummaryResponse = await res.json();
    if (!res.ok || data.error || !data.summary) return null;

    return data.summary;
  } catch {
    return null;
  }
}
