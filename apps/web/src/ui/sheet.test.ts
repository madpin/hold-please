import { expect, test } from "bun:test";
import { PARAMS } from "@hold-please/scene";
import { groups } from "./groups";
import { heights, resolveSnap } from "./sheet";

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
test("tabs omit unavailable groups and unavailable siblings", () => {
  const off = { ...PARAMS.wind.speed, available: false };
  expect(
    groups({
      rain: { distance: off },
      wind: { speed: PARAMS.wind.speed, howl: off },
    }),
  ).toEqual({ Wind: [{ path: "wind.speed", param: PARAMS.wind.speed }] });
});
