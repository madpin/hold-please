// Player value formatting.
import { expect, test } from "bun:test";
import { thunderRangeKm } from "@hold-please/scene";
import {
  clampRangeKey,
  formatKm,
  kmToPosition,
  nextRate,
  positionToKm,
  positionToRate,
  quantity,
  RANGE_MIN_GAP,
  RANGE_STEPS,
  rateToPosition,
  sliderValue,
  thunderFromPositions,
  thunderRangePositions,
  thunderRangeText,
} from "./units";

test("range slider keys clamp each thumb to the minimum gap", () => {
  expect(clampRangeKey([11, 999], 0, "End", false)).toEqual([862, 999]);
  expect(clampRangeKey([11, 999], 1, "Home", false)).toEqual([11, 148]);
  expect(clampRangeKey([11, 999], 0, "PageUp", false)).toEqual([21, 999]);
  expect(clampRangeKey([11, 999], 1, "PageUp", false)).toEqual([11, 1000]);
  expect(clampRangeKey([11, 999], 0, "ArrowRight", true)).toEqual([21, 999]);
  expect(clampRangeKey([11, 999], 0, "ArrowRight", false)).toBeNull();
});

test("rate labels agree with their displayed precision", () => {
  expect(quantity(0.99, "strikes/min", 1)).toBe("1 strike/min");
  expect(sliderValue("thunder.rate", 1.01, "strikes/min")).toBe(
    "1.01 strikes/min",
  );
  expect(quantity(0.7, "strikes/min", 1)).toBe("0.7 strikes/min");
});
test("physical units and normalized controls", () => {
  expect(quantity(1, "min")).toBe("1 min");
  expect(quantity(1, "s")).toBe("1 s");
  expect(sliderValue("rain.distance", 0, "")).toBe("2 m");
  expect(sliderValue("thunder.roll", 0.62, "")).toBe("62%");
  expect(sliderValue("surfaces.water", 0.45, "weight")).toBe("45%");
});

test("thunder range positions are log scaled over 0.1 to 40 km", () => {
  expect(kmToPosition(0.1)).toBe(0);
  expect(kmToPosition(40)).toBe(RANGE_STEPS);
  expect(kmToPosition(2)).toBe(
    Math.round((1000 * Math.log(20)) / Math.log(400)),
  );
  expect(kmToPosition(0.01)).toBe(0);
  expect(kmToPosition(900)).toBe(RANGE_STEPS);
  expect(positionToKm(0)).toBeCloseTo(0.1, 12);
  expect(positionToKm(RANGE_STEPS)).toBeCloseTo(40, 9);
  for (const km of [0.1, 0.7, 3, 12, 40])
    expect(positionToKm(kmToPosition(km))).toBeCloseTo(
      km,
      0 + (km < 1 ? 1 : 0),
    );
});
test("handle positions follow distance and spread and map back", () => {
  const [near, far] = thunderRangePositions(3, 0.5);
  const range = thunderRangeKm(3, 0.5);
  expect(positionToKm(near)).toBeCloseTo(range.nearKm, 0);
  expect(positionToKm(far)).toBeCloseTo(range.farKm, -0.3);
  const back = thunderFromPositions(near, far);
  expect(back.distance).toBeCloseTo(3, 0);
  expect(back.spread).toBeCloseTo(0.5, 1);
  expect(thunderRangePositions(3, 3.2)[0]).toBeLessThan(near);
});
test("handles a minimum gap apart describe a valid spread", () => {
  const { spread } = thunderFromPositions(300, 300 + RANGE_MIN_GAP);
  expect(spread).toBeGreaterThanOrEqual(0);
  expect(spread).toBeLessThan(0.01);
  expect(thunderFromPositions(0, RANGE_STEPS).spread).toBeLessThanOrEqual(3.2);
});
test("range readout", () => {
  expect(formatKm(0.5)).toBe("0.5");
  expect(formatKm(2.44)).toBe("2.4");
  expect(formatKm(11.6)).toBe("12");
  expect(thunderRangeText(3, 3.2)).toBe(
    "90% of strikes between 0.14 and 40 km · centre 3 km",
  );
});

test("a no-op drag of a clamped range slider keeps the scene values", () => {
  const [near, far] = thunderRangePositions(3, 3.2);
  expect(thunderFromPositions(near, far, { distance: 3, spread: 3.2 })).toEqual(
    {
      distance: 3,
      spread: 3.2,
    },
  );
  const moved = thunderFromPositions(near + 50, far, {
    distance: 3,
    spread: 3.2,
  });
  const trueFar = thunderRangeKm(3, 3.2, false).farKm;
  expect(moved.distance).toBeCloseTo(
    Math.sqrt(positionToKm(near + 50) * trueFar),
    6,
  );
});
test("rate slider: power curve over 0..60 with fine low-rate steps", () => {
  expect(positionToRate(0)).toBe(0);
  expect(positionToRate(1)).toBe(60);
  expect(positionToRate(0.5)).toBe(15);
  expect(rateToPosition(0)).toBe(0);
  expect(rateToPosition(60)).toBe(1);
  expect(rateToPosition(15)).toBeCloseTo(0.5, 12);
  expect(rateToPosition(99)).toBe(1);
  expect(rateToPosition(-3)).toBe(0);
  expect(positionToRate(2)).toBe(60);
  expect(positionToRate(-1)).toBe(0);
  // 0.1 steps below 2/min, 0.5 below 12, 1 above.
  expect(positionToRate(Math.sqrt(0.74 / 60))).toBe(0.7);
  expect(positionToRate(Math.sqrt(5.3 / 60))).toBe(5.5);
  expect(positionToRate(Math.sqrt(30.4 / 60))).toBe(30);
  // Every snapped rate survives a round trip through the slider, and the curve is monotone.
  let last = -1;
  for (let i = 0; i <= 1000; i++) {
    const rate = positionToRate(i / 1000);
    expect(rate).toBeGreaterThanOrEqual(last);
    last = rate;
    expect(positionToRate(rateToPosition(rate))).toBe(rate);
  }
  // Fine control at the low end: 1 per 1000 of travel is below 0.2 strikes/min up to 1 strike/min.
  expect(positionToRate(0.13) - positionToRate(0.12)).toBeLessThan(0.3);
  expect(sliderValue("thunder.rate", 45, "strikes/min")).toBe("45 strikes/min");
});

test("nextRate steps to the neighbouring snapped rate", () => {
  expect(nextRate(15, 1)).toBe(16);
  expect(nextRate(15, -1)).toBe(14);
  expect(nextRate(0, 1)).toBe(0.1);
  expect(nextRate(0, -1)).toBe(0);
  expect(nextRate(60, 1)).toBe(60);
  expect(nextRate(12, -1)).toBe(11.5);
  expect(nextRate(2, -1)).toBe(1.9);
  expect(nextRate(2, 1)).toBe(2.5);
});
