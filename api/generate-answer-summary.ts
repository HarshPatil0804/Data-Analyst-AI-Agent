import { DEFAULT_PROVIDER, isProviderId, ProviderError, callWithFallback, type ProviderId } from "./_providers/index.js";
import { jsonResponse, log, parseModelJson } from "./_lib/util.js";
import { checkRateLimit } from "./_lib/rateLimit.js";
import {
  LIMITS,
  RequestValidationError,
  readJsonObject,
  requireString,
  validateResponseLanguage,
  languageInstruction,
  wrapUntrusted,
  UNTRUSTED_DATA_INSTRUCTION,
} from "./_lib/validation.js";

export const config = { runtime: "edge" };

interface ParsedSummaryResponse {
  summary?: string;
}

const SYSTEM_PROMPT = `You are writing a very short caption underneath an already-computed, already-
verified answer to a data question. The result below is REAL — it was computed by actual SQL/Python
code, not by you. You are only narrating it in plain words, not calculating or double-checking it.

${UNTRUSTED_DATA_INSTRUCTION}

Rules:
- Use ONLY the question and the result given below. Never invent, estimate, or add any number, name, or
  fact that isn't directly present in the result.
- Write EXACTLY 1-2 short sentences. No bullet points, no markdown.
- If the result is empty (0 rows), say so plainly and briefly.
- Respond with ONLY a single JSON object, no markdown fences, in exactly this shape: {"summary": "..."}
- The summary value must be valid inside a JSON string: escape newlines as \\n and quotes as \\".`;

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const { limited } = await checkRateLimit(req);
  if (limited) {
    return jsonResponse({ error: "Too many requests. Please wait a moment and try again." }, 429);
  }

  let body: Record<string, unknown>;
  let question: string;
  let resultSummary: string;
  let responseLanguage: ReturnType<typeof validateResponseLanguage>;
  try {
    body = await readJsonObject(req);
    question = requireString(body.question, "question", LIMITS.QUESTION_CHARS);
    resultSummary = requireString(body.resultSummary, "resultSummary", LIMITS.RESULT_SUMMARY_CHARS);
    responseLanguage = validateResponseLanguage(body.responseLanguage);
  } catch (err) {
    if (err instanceof RequestValidationError) {
      return jsonResponse({ error: err.message }, 400);
    }
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const preferredProvider: ProviderId = isProviderId(body.provider) ? body.provider : DEFAULT_PROVIDER;

  log("answer_summary_request_received", { preferredProvider });

  const userPrompt = [
    wrapUntrusted("untrusted_question", question),
    wrapUntrusted("untrusted_result", resultSummary),
  ].join("\n\n");

  try {
    const { raw, providerUsed } = await callWithFallback(
      preferredProvider,
      SYSTEM_PROMPT + languageInstruction(responseLanguage),
      userPrompt,
      log
    );

    const parsed = parseModelJson<ParsedSummaryResponse>(raw);
    if (!parsed || typeof parsed.summary !== "string" || !parsed.summary.trim()) {
      return jsonResponse({ error: "Model response wasn't valid JSON with a summary." }, 502);
    }

    return jsonResponse({ summary: parsed.summary.trim().slice(0, 2000), provider: providerUsed }, 200);
  } catch (err) {
    if (err instanceof ProviderError) {
      log("answer_summary_all_providers_failed", { preferredProvider, status: err.status });
      return jsonResponse({ error: err.message }, err.status);
    }
    log("answer_summary_unhandled_exception", {
      preferredProvider,
      message: err instanceof Error ? err.message : String(err),
    });
    return jsonResponse({ error: "Something went wrong while contacting the AI service." }, 500);
  }
}
