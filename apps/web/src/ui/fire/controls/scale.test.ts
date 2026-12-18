import { expect, test } from "bun:test";
import { FIRE_PARAMS } from "@hold-please/scene";
import { fromPosition, toPosition, valueText } from "./scale";

test("distance uses logarithmic travel in both directions and clamps endpoints", () => {
  const range = FIRE_PARAMS.fire.distance;
  for (const [p, m] of [
    [0, 0.3],
    [0.5, 3],
    [1, 30],
  ]) {
    expect(fromPosition("fire.distance", p, range)).toBeCloseTo(m, 9);
    expect(toPosition("fire.distance", m, range)).toBeCloseTo(p, 9);
  }
  expect(fromPosition("fire.distance", -1, range)).toBe(0.3);
  expect(toPosition("fire.distance", 40, range)).toBe(1);
});
test("physical readouts and linear endpoints", () => {
  expect(valueText("fuel.moisture", 0.15, FIRE_PARAMS.fuel.moisture)).toBe(
    "16% MC",
  );
  expect(valueText("fire.size", 1, FIRE_PARAMS.fire.size)).toBe("3.00 m");
  expect(fromPosition("fuel.gas", 2, FIRE_PARAMS.fuel.gas)).toBe(1);
  expect(fromPosition("life.arcMin", 0.5, FIRE_PARAMS.life.arcMin)).toBe(63);
});
