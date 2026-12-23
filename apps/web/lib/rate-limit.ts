import { hitMemoryRateLimit, hitRateLimit, sha256Hex } from '@izhinga/security';
import { ApiError, clientIp, type RouteContext } from './api';
import { getRedis } from './runtime';

/** Per-IP fixed-window limit. If Redis is down it falls back to a per-process limit. */
export async function rateLimit(
  ctx: RouteContext,
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const key = `rl:cust:${bucket}:${sha256Hex(clientIp(ctx.req))}`;
  let result: { allowed: boolean; retryAfterSeconds: number };
  try {
    const redis = await getRedis();
    result = redis
      ? await hitRateLimit(redis, key, limit, windowSeconds)
      : hitMemoryRateLimit(key, limit, windowSeconds);
  } catch {
    result = hitMemoryRateLimit(key, limit, windowSeconds);
  }
  if (!result.allowed) {
    throw new ApiError(429, 'RATE_LIMITED', 'Too many requests. Try again shortly.', true, {
      'Retry-After': String(result.retryAfterSeconds),
    });
  }
}
