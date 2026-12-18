// Benchmark ratios use thread CPU and a rain reference measured in this process.
import { expect, test } from "bun:test";
import { fireBench } from "../../tools/fire-bench";

test("empty fire shell and closed bed stay within their CPU budgets", () => {
  const { checks } = fireBench(1, 2);
  expect(checks.shell.actual).toBeLessThanOrEqual(0.05 * 1.25);
  expect(checks.closedFraction.actual).toBeLessThanOrEqual(0.01 * 1.25);
}, 30_000);
