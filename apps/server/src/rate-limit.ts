// Per-client token buckets and trusted proxy address selection.

import { isIP } from "node:net";

export function clientIP(
  forwarded: string | undefined,
  hops: number,
  socket?: string,
) {
  const address =
    hops > 0 ? forwarded?.split(",").at(-hops)?.trim() : undefined;
  return address && isIP(address) ? address : (socket ?? "unknown");
}

export function createLimiter(
  capacity: number,
  windowMs: number,
  now = Date.now,
) {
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
      const bucket = buckets.get(key) ?? { tokens: capacity, updated: time };
      const elapsed = Math.max(0, time - bucket.updated);
      bucket.tokens = Math.min(capacity, bucket.tokens + elapsed * refillRate);
      bucket.updated = Math.max(time, bucket.updated);
      buckets.set(key, bucket);
      if (bucket.tokens < 1)
        return Math.ceil((1 - bucket.tokens) / refillRate / 1000);
      bucket.tokens -= 1;
      return 0;
    },
    stop: () => clearInterval(timer),
  };
}
