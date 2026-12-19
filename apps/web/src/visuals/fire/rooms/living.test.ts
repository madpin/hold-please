import { expect, test } from "bun:test";
import { falloff, flameLight, wallLuminance } from "./living";

test("flame motion repeats for a fixed clock and seed", () => {
  const at = (time: number, seed: number) =>
    flameLight([0.33, 0.35, 0.1], time, seed, 2.4);
  const first = at(3, 101);
  const later = at(1003, 101);
  expect(first.x).toBeCloseTo(later.x, 12);
  expect(first.y).toBeCloseTo(later.y, 12);
  expect(first.flicker).toBeCloseTo(later.flicker, 12);
  expect(at(3, 101)).not.toEqual(at(3, 102));
  expect(at(3, 101)).not.toEqual(at(3.1, 101));
});
test("flame motion is continuous across the hash cycle", () => {
  const at = (time: number) => flameLight([0.33, 0.35, 0.1], time, 101, 2.4);
  const before = at(1000 - 1e-6);
  const after = at(1000 + 1e-6);
  expect(before.x).toBeCloseTo(after.x, 4);
  expect(before.y).toBeCloseTo(after.y, 4);
  expect(before.flicker).toBeCloseTo(after.flicker, 4);
});
test("wall response grows with burn, heat and glow", () => {
  const mid = wallLuminance(0.6, 0.6, 0.6);
  for (const lower of [
    [0.2, 0.6, 0.6],
    [0.6, 0.2, 0.6],
    [0.6, 0.6, 0.2],
  ] as const)
    expect(wallLuminance(lower[0], lower[1], lower[2])).toBeLessThan(mid);
  expect(wallLuminance(1, 1, 1)).toBeGreaterThan(mid);
});
test("light halves at the falloff radius", () => {
  expect(falloff(0, 0.24)).toBe(1);
  expect(falloff(0.24, 0.24)).toBe(0.5);
  expect(falloff(0.48, 0.24)).toBeCloseTo(0.2);
});
