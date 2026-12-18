// Preset renders stay free of flutter echoes, tonal combs, block-rate lines and repeating noise.
import { expect, test } from "bun:test";
import type { PresetId } from "../../packages/scene/src/index";
import { mono, renderPreset } from "../../tools/preset-render";
import {
  autocorrelationPeak,
  blockRatePeak,
  highpass,
  linePeak,
} from "../../tools/texture-analysis";

const rate = 48000;
const settle = 2 * rate;
const presets: PresetId[] = [
  "distant-thunderstorm",
  "drizzle-leaves",
  "tin-roof-night",
  "window-storm",
];
const renders = new Map<string, Float32Array>();
function render(id: PresetId, tier: 1 | 2) {
  const key = `${id}:${tier}`;
  let out = renders.get(key);
  if (!out) {
    out = mono(renderPreset(id, 22, tier)).subarray(settle);
    renders.set(key, out);
  }
  return out;
}

for (const id of presets) {
  for (const tier of [1, 2] as const) {
    test(`${id} tier ${tier} has no periodic echo between 10 ms and 2 s`, () => {
      const x = highpass(render(id, tier), rate, 300);
      expect(autocorrelationPeak(x, 0.01 * rate, 2 * rate).peak).toBeLessThan(
        0.05,
      );
    }, 20000);
    test(`${id} tier ${tier} has no tonal comb between 300 Hz and 9 kHz`, () => {
      expect(linePeak(render(id, tier), rate)).toBeLessThan(3);
    }, 20000);
  }
}

test("no spectral line sits on the 375 Hz block-rate harmonics", () => {
  for (const reverb of [0, 0.5]) {
    const x = mono(
      renderPreset("distant-thunderstorm", 22, 2, {
        edit: (scene) => {
          scene.env.reverb = reverb;
        },
      }),
    ).subarray(settle);
    expect(blockRatePeak(x, rate)).toBeLessThan(6);
  }
}, 20000);

test("bed and patter noise do not repeat within 10 s", () => {
  // Tier 0 has no reverb and no per-drop voices.
  const x = mono(
    renderPreset("drizzle-leaves", 32, 0, {
      directed: false,
      edit: (scene) => {
        scene.thunder.rate = 0;
      },
    }),
  ).subarray(settle);
  const peak = autocorrelationPeak(
    highpass(x, rate, 300),
    0.01 * rate,
    10 * rate,
  );
  expect(peak.peak).toBeLessThan(0.02);
}, 20000);
