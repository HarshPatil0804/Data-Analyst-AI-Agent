/// <reference types="node" />
import { callGroq, GROQ_LABEL } from "./groq.js";
import { callGemini, GEMINI_LABEL } from "./gemini.js";
import { callMistral, MISTRAL_LABEL } from "./mistral.js";
import { callCerebras, CEREBRAS_LABEL } from "./cerebras.js";
import { callCohere, COHERE_LABEL } from "./cohere.js";
import { ProviderError, type ProviderId, type ProviderConfig } from "./types.js";

export { ProviderError } from "./types.js";
export type { ProviderId } from "./types.js";

// Single source of truth for which providers exist server-side. The
// client-side mirror of the id/label/tag triples (for the selector UI)
// lives in src/lib/providers.ts — keep the two in sync if a provider is
// added/removed here.
export const PROVIDERS: Record<ProviderId, ProviderConfig> = {
  groq: { label: GROQ_LABEL, envKey: "GROQ_API_KEY", call: callGroq },
  gemini: { label: GEMINI_LABEL, envKey: "GEMINI_API_KEY", call: callGemini },
  mistral: { label: MISTRAL_LABEL, envKey: "MISTRAL_API_KEY", call: callMistral },
  cerebras: { label: CEREBRAS_LABEL, envKey: "CEREBRAS_API_KEY", call: callCerebras },
  cohere: { label: COHERE_LABEL, envKey: "COHERE_API_KEY", call: callCohere },
};

export const DEFAULT_PROVIDER: ProviderId = "groq";

// Order the automatic failover cascades through when the preferred
// provider fails — roughly by capability/speed/free-tier generosity, with
// Cohere deliberately last given its much lower monthly-call cap.
export const FALLBACK_ORDER: ProviderId[] = ["groq", "gemini", "mistral", "cerebras", "cohere"];

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && (FALLBACK_ORDER as string[]).includes(value);
}

const PROVIDER_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new ProviderError("Provider timed out.", 504)), ms)
    ),
  ]);
}

export interface FallbackResult {
  raw: string;
  providerUsed: ProviderId;
  attempted: ProviderId[];
}

/**
 * Tries the preferred provider first, then cascades through the rest of
 * FALLBACK_ORDER on ANY failure — skipping any provider whose API key is not
 * configured. Only throws once every configured provider has been tried.
 */
export async function callWithFallback(
  preferredProvider: ProviderId,
  systemPrompt: string,
  userPrompt: string,
  log: (event: string, data?: Record<string, unknown>) => void
): Promise<FallbackResult> {
  const order = [preferredProvider, ...FALLBACK_ORDER.filter((id) => id !== preferredProvider)];
  const configured = order.filter((id) => Boolean(process.env[PROVIDERS[id].envKey]));

  if (configured.length === 0) {
    log("no_provider_configured", {});
    // Do not expose deployment configuration details to the caller.
    throw new ProviderError("The AI service is not configured on this server.", 500);
  }

  const attempted: ProviderId[] = [];

  for (const id of configured) {
    attempted.push(id);
    const apiKey = process.env[PROVIDERS[id].envKey] as string;
    try {
      const raw = await withTimeout(PROVIDERS[id].call(apiKey, systemPrompt, userPrompt), PROVIDER_TIMEOUT_MS);
      if (id !== preferredProvider) {
        log("provider_fallback_succeeded", { preferred: preferredProvider, actual: id, attempted });
      }
      return { raw, providerUsed: id, attempted };
    } catch (err) {
      log("provider_attempt_failed", {
        provider: id,
        status: err instanceof ProviderError ? err.status : undefined,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const triedCount = configured.length;
  throw new ProviderError(
    triedCount > 1
      ? `All ${triedCount} configured AI providers are busy right now — please try again in a moment.`
      : "The demo is popular right now — please try again in a moment.",
    429
  );
}
