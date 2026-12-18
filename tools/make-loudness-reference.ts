// Generates tests/fixtures/loudness-reference.json: the rain loudness table
// the fire presets are compared against (docs/fireplace.md §4.2). Each of the
// nine rain presets renders 30 s (48 kHz, block 128, seed = preset seed, no
// director timeline); we record the median 3 s short-term LUFS (first 3 s
// skipped) and the sample peak in dBFS. `bun tools/make-loudness-reference.ts
// [--check]`; --check compares to the committed file instead of writing it.
//
// Averaging: `shortTermLoudness` gives one LUFS value per 400 ms window every
// 100 ms; `slidingMeans(…, 30)` takes the arithmetic mean of 30 of those LUFS
// values (a 3 s span). The mean is therefore in the LUFS (dB) domain, not a
// power mean, so it reads a little lower than the energy-averaged loudness of
// a fluctuating signal. Docs §4.2 calls this the "3 s short-term loudness";
// that is this quantity, and fire results must be measured the same way.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Engine } from "../packages/engine/src/index";
import { PRESETS, type Scene } from "../packages/scene/src/index";
import {
  percentile,
  shortTermLoudness,
  slidingMeans,
} from "../tests/audio/loudness";

const sampleRate = 48000;
const block = 128;
export const loudnessReferenceFile = join(
  import.meta.dir,
  "../tests/fixtures/loudness-reference.json",
);

export type LoudnessRow = { lufs: number; peakDbfs: number };

/** Median 3 s short-term LUFS (first 3 s skipped) and sample peak of a render. */
export function measureLoudness(scene: Scene, seconds: number): LoudnessRow {
  const frames = Math.round(seconds * sampleRate);
  if (!Number.isSafeInteger(frames) || frames < 7 * sampleRate)
    throw new RangeError(
      `seconds must be at least 7 (3 s skipped, then 3 s means), got ${seconds}`,
    );
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const engine = new Engine({ sampleRate, seed: scene.seed });
  engine.setScene(scene, 0);
  // The last block is partial when `frames` is not a multiple of the block size.
  for (let offset = 0; offset < frames; offset += block) {
    const count = Math.min(block, frames - offset);
    engine.render(
      left.subarray(offset, offset + count),
      right.subarray(offset, offset + count),
      count,
    );
  }
  const means = slidingMeans(shortTermLoudness(left, right, sampleRate), 30);
  let peak = 0;
  for (let i = 0; i < frames; i++)
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  return {
    lufs: round(percentile(means.subarray(30), 0.5)),
    peakDbfs: round(20 * Math.log10(peak)),
  };
}

const round = (value: number) => Math.round(value * 100) / 100;

function summary(values: number[]) {
  return {
    min: round(Math.min(...values)),
    median: round(percentile(values, 0.5)),
    max: round(Math.max(...values)),
  };
}

export function generate() {
  const presets = Object.fromEntries(
    Object.entries(PRESETS).map(([id, scene]) => [
      id,
      measureLoudness(scene, 30),
    ]),
  );
  const rows = Object.values(presets);
  return {
    _meta: {
      sampleRate,
      block,
      seconds: 30,
      measure:
        "median of 3 s sliding means of BS.1770 400 ms short-term LUFS, first 3 s skipped; sample peak over the whole render",
      tool: "tools/make-loudness-reference.ts",
    },
    presets,
    summary: {
      lufs: summary(rows.map((r) => r.lufs)),
      peakDbfs: summary(rows.map((r) => r.peakDbfs)),
    },
  };
}

if (import.meta.main) {
  const text = `${JSON.stringify(generate(), null, 2)}\n`;
  if (process.argv.includes("--check")) {
    if (readFileSync(loudnessReferenceFile, "utf8") !== text) {
      console.error("loudness-reference.json differs");
      process.exitCode = 1;
    } else console.log("loudness-reference.json matches");
  } else writeFileSync(loudnessReferenceFile, text);
}
