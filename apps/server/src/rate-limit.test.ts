// Trusted proxy and token bucket tests.

import { expect, jest, test } from "bun:test";
import { clientIP, createLimiter } from "./rate-limit";

test("selects the configured entry from the right and falls back to the socket", () => {
  const forwarded = "192.0.2.1, 2001:db8::1, 192.0.2.3";
  const socket = "192.0.2.4";
  expect(clientIP(forwarded, 1, socket)).toBe("192.0.2.3");
  expect(clientIP(forwarded, 2, socket)).toBe("2001:db8::1");
  expect(clientIP(forwarded, 0, socket)).toBe(socket);
  expect(clientIP(forwarded, 4, socket)).toBe(socket);
  expect(clientIP(undefined, 1, socket)).toBe(socket);
  expect(clientIP("invalid", 1, socket)).toBe(socket);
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
