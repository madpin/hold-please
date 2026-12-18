import { expect, test } from "bun:test";
import {
  AbortDetector,
  percentile,
  rateSchedule,
  renderMarkdown,
} from "./load-test";

test("percentiles use nearest rank without mutating samples", () => {
  const values = [20, 1, 10, 4];
  expect(percentile(values, 0.5)).toBe(4);
  expect(percentile(values, 0.95)).toBe(20);
  expect(percentile([], 0.99)).toBeUndefined();
  expect(values).toEqual([20, 1, 10, 4]);
});

test("abort detector excludes capacity responses and expires old errors", () => {
  const detector = new AbortDetector();
  expect(detector.response(0, 500)).toBeUndefined();
  expect(detector.response(10_001, 503, true)).toBeUndefined();
  for (let index = 0; index < 4; index++) {
    expect(detector.response(10_002 + index, 502)).toBeUndefined();
  }
  expect(detector.response(10_009, 503)).toContain("Five unexpected 5xx");
  expect(detector.unexpected5xx).toBe(6);
});

test("health abort requires consecutive failures", () => {
  const detector = new AbortDetector();
  expect(detector.health(200, 3001)).toBeUndefined();
  expect(detector.health(200, 3000)).toBeUndefined();
  expect(detector.health(503, 2)).toBeUndefined();
  expect(detector.health(undefined, 2)).toContain("consecutive health");
});

test("open-loop schedule spaces requests inside each ramp stage", () => {
  expect([...rateSchedule(3000, [1, 2, 4])]).toEqual([
    0, 1000, 1500, 2000, 2250, 2500, 2750,
  ]);
  expect([...rateSchedule(1000, [0])]).toEqual([]);
  expect([...rateSchedule(1000, [2.5])]).toEqual([0, 400, 800]);
});

test("markdown identifies partial runs and escapes table content", () => {
  const output = renderMarkdown({
    label: "Local",
    base: "http://localhost:3199",
    date: "2026-12-18T10:00:00Z",
    flags: {},
    state: "ABORTED",
    reason: "Health check failed",
    notices: [],
    requests: {},
    streams: [
      {
        id: "scene|1",
        format: "mp3",
        status: 200,
        bytes: 320_000,
        steadyBytesPerSec: 16_000,
      },
    ],
    health: { count: 2, failures: 2, max: 3001 },
    limits: [],
    stats: [],
    statsErrors: 0,
    checks: [{ name: "Health", pass: false }],
  });
  expect(output).toContain("**ABORTED** — Health check failed");
  expect(output).toContain(
    "| scene\\|1 | mp3 | 200 | — | 320000 | 16000.0 | PASS |",
  );
  expect(output).toContain("- **FAIL** Health");
});
