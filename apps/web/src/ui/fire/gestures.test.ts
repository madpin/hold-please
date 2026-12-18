// Pointer and keyboard equivalents for the fire picture.
import { expect, test } from "bun:test";
import {
  dragDistance,
  keyAdjustment,
  pinchSize,
  wheelSize,
} from "./gestureValues";

test("vertical distance uses the log slider range over 60% of the picture", () => {
  expect(dragDistance(0.3, -300, 500).value).toBeCloseTo(30);
  expect(dragDistance(3, -150, 500).value).toBeCloseTo(30);
  expect(dragDistance(30, 600, 500).value).toBe(0.3);
  expect(dragDistance(2.5, 0.4, 500).value).toBe(2.5);
});

test("pinch doubles physical diameter and wheels integrate pixel distance", () => {
  expect(30 ** (pinchSize(0.4, 2).value - 0.4)).toBeCloseTo(2);
  expect(wheelSize(0.4, -100).value).toBeCloseTo(0.55);
  expect(wheelSize(0.4, 900).value).toBe(0);
  expect(pinchSize(0.4, 1000).value).toBe(1);
});

test("each picture key maps to the corresponding slider parameter", () => {
  const view = { size: 0.4, distance: 2.5 };
  for (const [key, value] of Object.entries({
    ArrowUp: 2.75,
    ArrowDown: 2.5 / 1.1,
    PageUp: 3.75,
    PageDown: 2.5 / 1.5,
    Home: 0.3,
    End: 30,
  })) {
    expect(keyAdjustment(key, false, view)).toEqual({
      path: "fire.distance",
      value,
    });
  }
  for (const key of ["+", "=", "-", "_"]) {
    for (const shift of [false, true]) {
      const result = keyAdjustment(key, shift, view);
      expect(result?.path).toBe("fire.size");
      expect(result?.value).toBeCloseTo(
        0.4 + (["-", "_"].includes(key) ? -1 : 1) * (shift ? 0.1 : 0.02),
      );
    }
  }
  expect(keyAdjustment("h", false, view)).toBeNull();
});
