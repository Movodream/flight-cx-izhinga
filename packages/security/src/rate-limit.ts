import type { Redis } from 'ioredis';

/** Fixed-window counter in Redis. Callers decide how to fail when Redis is unavailable. */
export async function hitRateLimit(
  redis: Redis,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const results = await redis.multi().incr(key).expire(key, windowSeconds, 'NX').ttl(key).exec();
  const count = Number(results?.[0]?.[1] ?? 0);
  const ttl = Number(results?.[2]?.[1] ?? windowSeconds);
  return { allowed: count <= limit, retryAfterSeconds: ttl > 0 ? ttl : windowSeconds };
}

const MEMORY_KEY = Symbol.for('izhinga.rate-limit.memory');
type Bucket = { count: number; resetAt: number };
type MemoryHolder = { [MEMORY_KEY]?: Map<string, Bucket> };

/**
 * Single-process fallback for local development when Redis is not configured.
 * It is NOT shared between processes or restarts, so staging/production must use Redis.
 */
export function hitMemoryRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): { allowed: boolean; retryAfterSeconds: number } {
  const holder = globalThis as unknown as MemoryHolder;
  const buckets = (holder[MEMORY_KEY] ??= new Map<string, Bucket>());
  const now = Date.now();
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowSeconds * 1000 };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  return {
    allowed: bucket.count <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}
