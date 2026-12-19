import { expect, test } from "bun:test";
import { PARAMS } from "@hold-please/scene";
import { groups } from "./groups";
import { heights, PEEK_MIN, resolveSnap } from "./sheet";

test("sheet clamps small viewports and projects releases in either direction", () => {
  expect(heights(-1)).toEqual([0, 0, 0]);
  expect(heights(120)).toEqual([120, 120, 120]);
  expect(heights(300)).toEqual([300, 300, 300]);
  expect(heights(800)).toEqual([316, 496, 800]);
  expect(heights(1000)).toEqual([350, 620, 1000]);
  expect(resolveSnap(430, 0, 800)).toBe(1);
  expect(resolveSnap(430, 2, 800)).toBe(2);
  expect(resolveSnap(430, -2, 800)).toBe(0);
  expect(resolveSnap(9999, 0, 800)).toBe(2);
});
test("stops stay ordered and peek never drops below its minimum while the viewport allows it", () => {
  for (const h of [320, 360, 568, 640, 667, 812, 844, 915, 1024, 1366]) {
    const [peek, half, full] = heights(h);
    expect(peek).toBeLessThanOrEqual(half);
    expect(half).toBeLessThanOrEqual(full);
    expect(full).toBe(h);
    expect(peek).toBeGreaterThanOrEqual(Math.min(PEEK_MIN, h));
  }
  expect(heights(844)).toEqual([316, 523, 844]);
  expect(heights(640)).toEqual([316, 397, 640]);
});
test("a release between two stops snaps by position, and flings project one stop at a time", () => {
  const vh = 844;
  const [peek, half, full] = heights(vh);
  expect(resolveSnap(peek, 0, vh)).toBe(0);
  expect(resolveSnap(half, 0, vh)).toBe(1);
  expect(resolveSnap(full, 0, vh)).toBe(2);
  // Slow drags settle on the nearest stop.
  expect(resolveSnap(peek + 100, 0, vh)).toBe(0);
  expect(resolveSnap(half - 20, 0, vh)).toBe(1);
  // A short flick up from peek lands on half, not full.
  expect(resolveSnap(peek + 80, 1.6, vh)).toBe(1);
  expect(resolveSnap(peek + 150, 1, vh)).toBe(1);
  // A strong flick up from peek reaches full.
  expect(resolveSnap(peek + 200, 3, vh)).toBe(2);
  // Flicks down from half and full.
  expect(resolveSnap(half - 40, -1.2, vh)).toBe(0);
  expect(resolveSnap(full - 60, -1.5, vh)).toBe(1);
  // Velocity is capped, so a runaway value cannot skip past full or below peek.
  expect(resolveSnap(half, 50, vh)).toBe(2);
  expect(resolveSnap(half, -50, vh)).toBe(0);
});
test("tabs omit unavailable groups and unavailable siblings", () => {
  const off = { ...PARAMS.wind.speed, available: false };
  expect(
    groups({
      rain: { distance: off },
      wind: { speed: PARAMS.wind.speed, howl: off },
    }),
  ).toEqual({ Wind: [{ path: "wind.speed", param: PARAMS.wind.speed }] });
});
