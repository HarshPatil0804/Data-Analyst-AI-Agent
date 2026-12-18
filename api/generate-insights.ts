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

interface ParsedInsightResponse {
  narrative?: string;
}

// Deliberately narrow: this model is never given raw rows or asked to
// compute anything. It only ever narrates numbers it's handed.
const SYSTEM_PROMPT = `You are a data analyst narrating REAL, precomputed statistics about a
dataset to answer an open-ended question. The numbers below have already been computed
correctly by real code — you are not calculating or estimating anything yourself.

${UNTRUSTED_DATA_INSTRUCTION}

Rules:
- Use ONLY the numbers given below. Never invent, estimate, guess, or extrapolate a figure
  that isn't directly present in the statistics.
- If the question asks about something the statistics don't cover, say so honestly instead of guessing.
- Write 2-4 sentences of plain, direct prose. No bullet lists, no markdown formatting.
- Respond with ONLY a single JSON object, no markdown fences, in exactly this shape: {"narrative": "..."}
- The narrative value must be valid inside a JSON string: escape newlines as \\n and quotes as \\".`;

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
  let statsSummary: string;
  let responseLanguage: ReturnType<typeof validateResponseLanguage>;
  try {
    body = await readJsonObject(req);
    question = requireString(body.question, "question", LIMITS.QUESTION_CHARS);
    statsSummary = requireString(body.statsSummary, "statsSummary", LIMITS.STATS_CHARS);
    responseLanguage = validateResponseLanguage(body.responseLanguage);
  } catch (err) {
    if (err instanceof RequestValidationError) {
      return jsonResponse({ error: err.message }, 400);
    }
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const preferredProvider: ProviderId = isProviderId(body.provider) ? body.provider : DEFAULT_PROVIDER;

  log("insights_request_received", { preferredProvider });

  const userPrompt = [
    wrapUntrusted("untrusted_statistics", statsSummary),
    wrapUntrusted("untrusted_question", question),
  ].join("\n\n");

  try {
    const { raw, providerUsed } = await callWithFallback(
      preferredProvider,
      SYSTEM_PROMPT + languageInstruction(responseLanguage),
      userPrompt,
      log
    );

    const parsed = parseModelJson<ParsedInsightResponse>(raw);
    if (!parsed || typeof parsed.narrative !== "string" || !parsed.narrative.trim()) {
      return jsonResponse(
        { error: "Model response wasn't valid JSON with a narrative." },
        502
      );
    }

    return jsonResponse({ narrative: parsed.narrative.trim().slice(0, 8000), provider: providerUsed }, 200);
  } catch (err) {
    if (err instanceof ProviderError) {
      log("insights_all_providers_failed", { preferredProvider, status: err.status });
      return jsonResponse({ error: err.message }, err.status);
    }
    log("insights_unhandled_exception", {
      preferredProvider,
      message: err instanceof Error ? err.message : String(err),
    });
    return jsonResponse({ error: "Something went wrong while contacting the AI service." }, 500);
  }
}
