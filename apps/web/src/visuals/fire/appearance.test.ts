import { expect, test } from "bun:test";
import { motionPhase, transition, unit } from "./appearance";

test("live motion preference changes phase speed without resetting its position", () => {
  const phase = motionPhase(false);
  expect(phase(120, 0)).toBe(120);
  expect(phase(120, 1)).toBe(120);
  expect(phase(121, 1)).toBeCloseTo(120.35);
  expect(phase(121, 0)).toBeCloseTo(120.35);
  expect(phase(122, 0)).toBeCloseTo(121.35);
});

test("display transitions ease to the new value and reverse continuously", () => {
  const edit = transition(0);
  expect(edit(1, 0)).toBe(0);
  expect(edit(1, 0.1)).toBeCloseTo(0.15625);
  expect(edit(1, 0.1)).toBeCloseTo(0.5);
  expect(edit(0, 0)).toBeCloseTo(0.5);
  expect(edit(0, 0.4)).toBe(0);
});

test("dim bounds input and reaches the night setting in 400 ms", () => {
  expect([unit(-1), unit(0.5), unit(2), unit(NaN)]).toEqual([0, 0.5, 1, 0]);
  const dim = transition(0);
  expect(dim(unit(2), 0.2)).toBe(0.5);
  expect(dim(unit(2), 0.2)).toBe(1);
});
