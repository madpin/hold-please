// Immersive control and timing tests.
import { expect, test } from "bun:test";
import { chrome, toggleChrome, doubleTap, chipIdle } from "./chrome";

test("chrome toggles and returns to the player", () => {
  toggleChrome();
  expect(chrome.getState().immersive).toBe(true);
  toggleChrome();
  expect(chrome.getState().immersive).toBe(false);
});
test("double taps require both proximity and timing", () => {
  const tap = { time: 0, x: 0, y: 0 };
  expect(doubleTap(null, tap)).toBe(false);
  expect(doubleTap(tap, { ...tap, time: 320, x: 24 })).toBe(true);
  expect(doubleTap(tap, { ...tap, time: 321 })).toBe(false);
  expect(doubleTap(tap, { ...tap, x: 20, y: 20 })).toBe(false);
});
test("chip dims after inactivity", () => {
  expect(chipIdle(2499)).toBe(false);
  expect(chipIdle(2500)).toBe(true);
});
