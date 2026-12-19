/// <reference types="node" />
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { log } from "./util.js";

const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN;

// Shared budget across all three routes: 20 requests / 60s per IP.
export const RATE_LIMIT_MAX = 20;
export const RATE_LIMIT_WINDOW_MS = 60_000;

const ratelimit: Ratelimit | null =
  url && token
    ? new Ratelimit({
        redis: new Redis({ url, token }),
        limiter: Ratelimit.slidingWindow(RATE_LIMIT_MAX, "60 s"),
        analytics: true,
        prefix: "ai-data-analyst-agent",
      })
    : null;

if (!ratelimit && process.env.NODE_ENV !== "production") {
  console.warn(
    "UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN not set — using the in-memory fallback in production; local development is not rate limited."
  );
}

/**
 * In-memory sliding-window limiter. Used in production when Upstash is not
 * configured or is unreachable, so an outage never means unlimited requests
 * (per server instance). Exported for tests.
 */
export class SlidingWindowLimiter {
  private hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  check(key: string, now: number = Date.now()): { limited: boolean; remaining: number } {
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return { limited: true, remaining: 0 };
    }
    recent.push(now);
    this.hits.set(key, recent);
    // Opportunistic cleanup so a long-lived process does not grow forever.
    if (this.hits.size > 10_000) {
      for (const [k, times] of this.hits) {
        if (times.every((t) => t <= cutoff)) this.hits.delete(k);
      }
    }
    return { limited: false, remaining: this.limit - recent.length };
  }

  reset(): void {
    this.hits.clear();
  }
}

const memoryLimiter = new SlidingWindowLimiter(RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);

export function getClientIp(req: Request): string {
  // Vercel sets x-vercel-forwarded-for / x-forwarded-for at the edge. Prefer
  // the platform-specific header when present, then the first forwarded hop,
  // then x-real-ip. In non-Vercel self-hosting, put the API behind a proxy
  // that overwrites these headers — clients can spoof them otherwise.
  const vercelForwarded = req.headers.get("x-vercel-forwarded-for");
  const forwardedFor = req.headers.get("x-forwarded-for");
  const realIp = req.headers.get("x-real-ip");
  const ip =
    vercelForwarded?.split(",")[0]?.trim() ||
    forwardedFor?.split(",")[0]?.trim() ||
    realIp?.trim();
  return ip || "unknown";
}

export interface RateLimitResult {
  limited: boolean;
  remaining: number;
}

export interface RateLimitOptions {
  /** Forces the in-memory limiter to be consulted (used by tests). */
  forceMemory?: boolean;
}

/**
 * Checks the shared rate limit for a client IP.
 *
 * - Upstash configured: Upstash is authoritative; if it errors, the in-memory
 *   limiter takes over (production-level protection, not unlimited).
 * - Upstash not configured: production uses the in-memory limiter; local
 *   development and tests stay unlimited so development is not disrupted.
 */
export async function checkRateLimit(
  req: Request,
  options: RateLimitOptions = {}
): Promise<RateLimitResult> {
  const ip = getClientIp(req);
  const useMemory =
    options.forceMemory === true ||
    Boolean(ratelimit) ||
    process.env.NODE_ENV === "production";

  let memoryRemaining = Infinity;
  if (useMemory) {
    const mem = memoryLimiter.check(ip);
    if (mem.limited) {
      log("rate_limit_exceeded", { source: "memory" });
      return { limited: true, remaining: 0 };
    }
    memoryRemaining = mem.remaining;
  }

  if (!ratelimit || options.forceMemory) {
    return { limited: false, remaining: memoryRemaining };
  }

  try {
    const { success, remaining } = await ratelimit.limit(ip);
    if (!success) log("rate_limit_exceeded", { source: "upstash" });
    return { limited: !success, remaining: Math.min(remaining, memoryRemaining) };
  } catch (err) {
    log("rate_limit_check_failed", {
      message: err instanceof Error ? err.message : String(err),
      fallback: "memory",
    });
    return { limited: false, remaining: memoryRemaining };
  }
}

/** Test helper. */
export function resetMemoryRateLimit(): void {
  memoryLimiter.reset();
}
