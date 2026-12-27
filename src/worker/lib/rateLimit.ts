type RateLimitEnv = Pick<Env, "AUTH_RATE_LIMITER">;

type LocalBucket = {
  count: number;
  resetAt: number;
};

const LOCAL_LIMIT = 10;
const LOCAL_WINDOW_MS = 60_000;
const localBuckets = new Map<string, LocalBucket>();

export function requestClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return (
    request.headers.get("cf-connecting-ip") ||
    forwarded?.split(",")[0]?.trim() ||
    "local"
  );
}

function localRateLimit(key: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  if (localBuckets.size > 2_000) {
    for (const [name, bucket] of localBuckets) {
      if (bucket.resetAt <= now) localBuckets.delete(name);
    }
  }
  const current = localBuckets.get(key);
  if (!current || current.resetAt <= now) {
    localBuckets.set(key, { count: 1, resetAt: now + LOCAL_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }
  if (current.count >= LOCAL_LIMIT) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  current.count += 1;
  return { allowed: true, retryAfter: 0 };
}

/**
 * Production uses the Workers Rate Limiting binding. The per-isolate fallback
 * keeps local development and tests protected, but is not a distributed limit.
 */
export async function consumeAuthAttempt(
  env: RateLimitEnv,
  key: string,
): Promise<{ allowed: boolean; retryAfter: number }> {
  if (env.AUTH_RATE_LIMITER) {
    try {
      const outcome = await env.AUTH_RATE_LIMITER.limit({ key });
      return { allowed: outcome.success, retryAfter: outcome.success ? 0 : 60 };
    } catch {
      // Fall through to the local guard if the binding is unavailable.
    }
  }
  return localRateLimit(key);
}