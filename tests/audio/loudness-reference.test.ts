// Checks that the committed rain loudness table still matches a short re-render.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PRESETS } from "../../packages/scene/src/index";
import {
  loudnessReferenceFile,
  measureLoudness,
} from "../../tools/make-loudness-reference";

const table = JSON.parse(readFileSync(loudnessReferenceFile, "utf8")) as {
  presets: Record<string, { lufs: number; peakDbfs: number }>;
};

test("loudness reference covers the nine rain presets", () => {
  expect(Object.keys(table.presets).sort()).toEqual(
    Object.keys(PRESETS).sort(),
  );
});

test("a 10 s re-render of drizzle-leaves matches the table within 0.3 LU", () => {
  const { lufs, peakDbfs } = measureLoudness(PRESETS["drizzle-leaves"], 10);
  expect(Math.abs(lufs - table.presets["drizzle-leaves"].lufs)).toBeLessThan(
    0.3,
  );
  // A shorter render can only have a lower or equal peak.
  expect(peakDbfs).toBeLessThanOrEqual(
    table.presets["drizzle-leaves"].peakDbfs + 0.01,
  );
});

test("a render whose length is not a whole number of blocks handles the partial tail", () => {
  // 7 s plus 50 frames: 50 is not a multiple of the 128-frame block.
  const odd = measureLoudness(PRESETS["drizzle-leaves"], 7 + 50 / 48000);
  const whole = measureLoudness(PRESETS["drizzle-leaves"], 7);
  expect(Number.isFinite(odd.lufs)).toBe(true);
  expect(Number.isFinite(odd.peakDbfs)).toBe(true);
  expect(Math.abs(odd.lufs - whole.lufs)).toBeLessThan(0.05);
});

test("measureLoudness rejects durations too short to measure", () => {
  for (const seconds of [0, -1, NaN, Infinity, 3])
    expect(() => measureLoudness(PRESETS["drizzle-leaves"], seconds)).toThrow(
      RangeError,
    );
});
