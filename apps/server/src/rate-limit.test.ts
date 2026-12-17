// Rate-limit key and token bucket tests.

import { expect, jest, test } from "bun:test";
import { clientIP, createLimiter } from "./rate-limit";

test("selects the configured entry from the right and falls back to the socket", () => {
  const forwarded = "192.0.2.1, 2001:db8::1, 192.0.2.3";
  const socket = "192.0.2.4";
  expect(clientIP(forwarded, 1, socket)).toBe("192.0.2.3");
  expect(clientIP(forwarded, 2, socket)).toBe("2001:db8:0:0::/64");
  expect(clientIP(forwarded, 0, socket)).toBe(socket);
  expect(clientIP(forwarded, 4, socket)).toBe(socket);
  expect(clientIP(undefined, 1, socket)).toBe(socket);
  expect(clientIP("invalid", 1, socket)).toBe(socket);
  expect(clientIP(undefined, 1)).toBe("unknown");
});

test("believes CF-Connecting-IP only from a Cloudflare peer", () => {
  expect(clientIP("162.158.0.1", 1, undefined, "203.0.113.5")).toBe(
    "203.0.113.5",
  );
  expect(clientIP("192.0.2.3", 1, undefined, "203.0.113.5")).toBe("192.0.2.3");
});

test("prunes idle buckets on the minute without clearing active buckets", () => {
  jest.useFakeTimers();
  let time = 0;
  const limiter = createLimiter(1, 60_000, () => time);
  try {
    expect(limiter.take("idle")).toBe(0);
    time = 59_999;
    expect(limiter.take("active")).toBe(0);
    jest.advanceTimersByTime(59_999);
    time = 60_000;
    jest.advanceTimersByTime(1);
    // Rewind the injected clock so refilling cannot mask a retained bucket.
    time = 0;
    expect(limiter.take("idle")).toBe(0);
    expect(limiter.take("active")).toBe(60);
  } finally {
    limiter.stop();
    jest.useRealTimers();
  }
});

test("caps buckets and evicts the least recently used key", () => {
  const limiter = createLimiter(1, 60_000, () => 0, 2);
  try {
    expect(limiter.take("a")).toBe(0);
    expect(limiter.take("b")).toBe(0);
    // Taking "a" again moves it behind "b".
    expect(limiter.take("a")).toBe(60);
    expect(limiter.take("c")).toBe(0);
    expect(limiter.size).toBe(2);
    // "a" survived the eviction; "b" did not and starts with a full bucket.
    expect(limiter.take("a")).toBe(60);
    expect(limiter.take("b")).toBe(0);
    expect(limiter.size).toBe(2);
    // That insertion evicted "c", the oldest entry at the time.
    expect(limiter.take("c")).toBe(0);
  } finally {
    limiter.stop();
  }
});
