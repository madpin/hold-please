import { expect, test } from "bun:test";
import { flameRamp } from "./flame";

test("flame ramp stays in gamut and brightens monotonically from soot to hot gas", () => {
  let previous = flameRamp(-1);
  expect(previous).toEqual(flameRamp(0));
  for (let i = 0; i <= 100; i++) {
    const colour = flameRamp(i / 100);
    colour.forEach((value, k) => {
      expect(value).toBeGreaterThanOrEqual(previous[k]);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    });
    previous = colour;
  }
  expect(flameRamp(2)).toEqual(previous);
  expect(previous[1]).toBeGreaterThan(0.6);
});
