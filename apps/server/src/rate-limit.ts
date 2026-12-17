// Per-client token buckets and the rate-limit key for a request.

import { resolveClient } from "./client-ip";

export const MAX_BUCKETS = 50_000;

export function clientIP(
  forwarded: string | undefined,
  hops: number,
  socket?: string,
  cfConnectingIP?: string,
) {
  return resolveClient(
    { forwardedFor: forwarded, cfConnectingIP, socket },
    hops,
  ).key;
}

export function createLimiter(
  capacity: number,
  windowMs: number,
  now = Date.now,
  maxBuckets = MAX_BUCKETS,
) {
  // Map order is insertion order; re-inserting on every take keeps the least recently seen key first.
  const buckets = new Map<string, { tokens: number; updated: number }>();
  const refillRate = capacity / windowMs;
  const timer = setInterval(() => {
    const time = now();
    for (const [key, bucket] of buckets) {
      if (time - bucket.updated >= windowMs) buckets.delete(key);
    }
  }, 60_000).unref();

  return {
    take(key: string) {
      const time = now();
      let bucket = buckets.get(key);
      if (bucket) buckets.delete(key);
      else {
        bucket = { tokens: capacity, updated: time };
        if (buckets.size >= maxBuckets) {
          const oldest = buckets.keys().next();
          if (!oldest.done) buckets.delete(oldest.value);
        }
      }
      const elapsed = Math.max(0, time - bucket.updated);
      bucket.tokens = Math.min(capacity, bucket.tokens + elapsed * refillRate);
      bucket.updated = Math.max(time, bucket.updated);
      buckets.set(key, bucket);
      if (bucket.tokens < 1)
        return Math.ceil((1 - bucket.tokens) / refillRate / 1000);
      bucket.tokens -= 1;
      return 0;
    },
    get size() {
      return buckets.size;
    },
    stop: () => clearInterval(timer),
  };
}
