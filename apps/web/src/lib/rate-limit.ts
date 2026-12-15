import "server-only";
import { getRedis } from "@/lib/redis";

type Result = { ok: boolean; remaining: number; retryAfterSec: number };

const memory = new Map<string, { count: number; resetAt: number }>();

function memoryLimit(key: string, limit: number, windowMs: number): Result {
  const now = Date.now();
  const b = memory.get(key);
  if (!b || b.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterSec: 0 };
  }
  b.count += 1;
  return { ok: b.count <= limit, remaining: Math.max(0, limit - b.count), retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
}

/**
 * Fixed-window limiter. Uses Redis (shared across instances) and transparently falls back
 * to a per-process map if Redis is not configured or unreachable.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<Result> {
  const redis = getRedis();
  if (redis) {
    try {
      const k = `rl:${key}`;
      const count = await redis.incr(k);
      if (count === 1) await redis.pexpire(k, windowMs);
      const ttl = Math.max(await redis.pttl(k), 0);
      return { ok: count <= limit, remaining: Math.max(0, limit - count), retryAfterSec: Math.ceil(ttl / 1000) };
    } catch {
      /* fall through to memory */
    }
  }
  return memoryLimit(key, limit, windowMs);
}
