import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { lifecyclePhase } from "./logs";
import { flameLight } from "./rooms/living";
import { fireMotion } from "./types/candle.helpers";

const boundaries = [1000, 2000, 16384, 100000];
const frame = 1 / 60;

function maxFrameStep(centre: number, phase: (time: number) => number) {
  let state = 101;
  let max = 0;
  for (let i = 0; i < 2048; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const time = centre + 4 * (state / 2 ** 32 - 0.5);
    max = Math.max(max, Math.abs(phase(time + frame) - phase(time)));
  }
  return max;
}

test("fire clock, hearth seed offset and candle phases advance unwrapped", () => {
  const clocks = [
    { phase: (t: number) => t, speed: 1 },
    { phase: (t: number) => t + 28, speed: 1 },
    { phase: (t: number) => fireMotion(t, 0.8, 0).phase, speed: 1 },
  ];
  for (const { phase, speed } of clocks) {
    expect(phase(1000.01) - phase(999.99)).toBeCloseTo(0.02 * speed, 9);
    const control = maxFrameStep(500, phase);
    expect(control).toBeCloseTo(frame * speed, 9);
    for (const time of boundaries) {
      expect(maxFrameStep(time, phase)).toBeCloseTo(control, 9);
      const uploadStep = maxFrameStep(time, (t) => Math.fround(phase(t)));
      const ulp =
        speed === 0 ? 0 : 2 ** (Math.floor(Math.log2(phase(time))) - 23);
      expect(uploadStep).toBeLessThanOrEqual(control + ulp);
    }
  }
});

test("lifecycle phase advances by one cache tick at clock boundaries", () => {
  for (const rate of [4, 8]) {
    const phase = (t: number) => lifecyclePhase(t, rate);
    const control = maxFrameStep(500, phase);
    expect(control).toBe(1 / rate);
    expect(phase(1000.01) - phase(999.99)).toBe(control);
    for (const time of boundaries)
      expect(maxFrameStep(time, phase)).toBe(control);
  }
});

test("room flicker interpolates across hash cells at a fractional rate", () => {
  const hz = 2.43751;
  const flicker = (t: number) =>
    flameLight([0.33, 0.35, 0.1], t, 101, hz).flicker;
  // Signed hash range is 2 and smoothstep's maximum derivative is 1.5.
  const limit = 0.23 * 3 * (Math.round(1000 * hz) / 1000);
  expect(Math.abs(flicker(1000.01) - flicker(999.99))).toBeLessThan(
    limit * 0.02,
  );
  for (const time of boundaries) {
    const step = maxFrameStep(time, flicker);
    expect(step).toBeLessThanOrEqual(limit * frame);
    expect(step).toBeCloseTo(maxFrameStep(time % 1000, flicker), 9);
  }
});

test("fire shaders only use the intentional ambient and grain clock moduli", () => {
  const shaders = new URL("./shaders/", import.meta.url);
  const timeMod = /\bmod\s*\(\s*(?:localTime|time|t|phase|frame)\b[^;]*/g;
  const allowed: Record<string, string[]> = {
    "finish.glsl": ["mod(frame,61.)*vec2(17.,29.)"],
    "particles.glsl": ["mod(localTime+birth.x,8.)"],
  };
  for (const file of readdirSync(shaders).filter((file) =>
    file.endsWith(".glsl"),
  )) {
    const source = readFileSync(new URL(file, shaders), "utf8");
    expect([...(source.match(timeMod) ?? [])]).toEqual(allowed[file] ?? []);
  }
});

test("fire pass inputs do not wrap time before uploading uniforms", () => {
  const sources = new URL("./", import.meta.url);
  for (const file of readdirSync(sources, {
    encoding: "utf8",
    recursive: true,
  })) {
    if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
    const source = readFileSync(new URL(file, sources), "utf8");
    expect(source).not.toMatch(/%\s*(?:1000|16384)\b/);
  }
});
