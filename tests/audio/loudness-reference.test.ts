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
