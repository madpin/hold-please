import { expect, test } from "bun:test";
import { fireMotion } from "./candle.helpers";

test("the candle gutters briefly and can be sampled out of order", () => {
  const peak = fireMotion(5.2, 0.8, 0);
  expect(peak.gutter).toBeCloseTo(1);
  expect(fireMotion(4.2, 0.8, 0).gutter).toBeLessThan(0.01);
  const later = fireMotion(1005.2, 0.8, 0);
  expect(later.phase).toBe(1005.2);
  expect(later.gutter).toBeCloseTo(peak.gutter);
});

test("bellows pressure follows draft and peaks independently of the gutter", () => {
  const peak = fireMotion(4.2, 1, 0.2);
  expect(peak.bellows).toBeCloseTo(1);
  expect(peak.gust).toBe(0.2);
  expect(fireMotion(4.2, 0, 0).bellows).toBeCloseTo(0.25);
  expect(fireMotion(5.2, 1, 0).bellows).toBeLessThan(0.01);
  expect(fireMotion(-1, 1, 0).phase).toBe(0);
});
