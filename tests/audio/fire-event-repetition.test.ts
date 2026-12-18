// Event-train repetition and sparse-overlap measurements.
import { expect, test } from "bun:test";
import { eventTimingPeak } from "../../tools/fire-metrics";

test("empty or sparse tails cannot create an event repetition finding", () => {
  expect(eventTimingPeak([], 6)).toBeNull();
  expect(eventTimingPeak([0.25, 1.1, 1.37, 2.1], 6)).toBeNull();
  const clock = Array.from({ length: 24 }, (_, i) => (i + 0.5) / 4);
  expect(eventTimingPeak(clock, 6)).toBeGreaterThan(0.99);
});
