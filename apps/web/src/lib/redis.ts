import "server-only";
import Redis from "ioredis";

const g = globalThis as unknown as { redis?: Redis | null };

/** Lazy shared client. Returns null when REDIS_URL is unset so callers can degrade gracefully. */
export function getRedis(): Redis | null {
  if (g.redis !== undefined) return g.redis;
  const url = process.env.REDIS_URL;
  if (!url) return (g.redis = null);
  const client = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false, connectTimeout: 2000 });
  client.on("error", () => {}); // failures are handled per-call (fallback), don't crash the process
  return (g.redis = client);
}
