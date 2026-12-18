// Combustion bed spectra, output calibration and independent bus controls.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newFireParams } from "../../packages/engine/src/fire/defaults";
import { Engine } from "../../packages/engine/src/index";
import { FIRE_PRESETS } from "../../packages/scene/src/index";
import {
  bandEnergyDb,
  lappingDepth,
  shortTimeCentroid,
  spectrumTilt,
  toMono,
  welchPsd,
} from "../../tools/fire-metrics";
import { percentile, shortTermLoudness } from "./loudness";

const rate = 48000;
function render(patch: Parameters<Engine["setFireParams"]>[0], seconds = 3) {
  const mix = structuredClone(FIRE_PRESETS["fire/wood-hearth"]);
  const layer = mix.layers[0];
  layer.params = newFireParams();
  layer.params.burn.crackle = 0;
  mix.shared.wind.speed = 0;
  const engine = new Engine({ sampleRate: rate, seed: 101, debugFinite: true });
  engine.setMix(mix, 0);
  engine.setFireParams(patch, 0);
  const left = new Float32Array(seconds * rate),
    right = left.slice();
  engine.render(left, right, left.length);
  return { left, right, mono: toMono(left, right) };
}

test("default wood bed meets the loudness, octave tilt and flame modulation bounds", () => {
  const { left, right, mono } = render({}, 16);
  const steady = mono.subarray(3 * rate);
  const windows = shortTermLoudness(left, right, rate, 3).subarray(30);
  expect(percentile(windows, 0.5)).toBeWithin(-24, -18);
  for (const [lo, hi] of [
    [30, 400],
    [400, 4000],
  ]) {
    expect(spectrumTilt(steady, rate, { lo, hi })).toBeWithin(-9, -5);
  }
  expect(lappingDepth(steady, rate)).toBeGreaterThanOrEqual(3);
  const { psd, binHz } = welchPsd(steady, rate);
  let largestPeak = 0;
  for (let k = Math.ceil(30 / binHz); k <= 8000 / binHz; k++) {
    const neighbours = psd.slice(k - 4, k + 5);
    neighbours[4] = neighbours[8];
    const median = percentile(neighbours.subarray(0, 8), 0.5);
    largestPeak = Math.max(largestPeak, 10 * Math.log10(psd[k] / median));
  }
  expect(largestPeak).toBeLessThan(6);
});

test("combustion brightens with intensity and darkens with distance and diameter", () => {
  const centre = (patch: Parameters<typeof render>[0]) =>
    percentile(shortTimeCentroid(render(patch).mono, rate), 0.5);
  expect(centre({ fire: { intensity: 1 } })).toBeGreaterThan(
    centre({ fire: { intensity: 0.2 } }),
  );
  expect(centre({ fire: { distance: 0.3 } })).toBeGreaterThan(
    centre({ fire: { distance: 30 } }),
  );
  expect(centre({ fire: { size: 0 } })).toBeGreaterThan(
    centre({ fire: { size: 1 } }),
  );
});

test("moisture adds independent air-band energy and dulls the roar", () => {
  function power(roar: number, moisture: number, lo: number, hi: number) {
    const { mono } = render(
      { burn: { roar, hiss: 0, flicker: 0 }, fuel: { moisture } },
      5,
    );
    return bandEnergyDb(mono, rate, lo, hi);
  }
  expect(power(0, 1, 3000, 9000)).toBeGreaterThan(power(0, 0, 3000, 9000));
  expect(power(1, 1, 400, 1500)).toBeLessThan(power(1, 0, 400, 1500));
});

test("preset beds retain headroom at the closest distance", () => {
  const peaks: Record<string, number> = {};
  for (const [id, preset] of Object.entries(FIRE_PRESETS)) {
    const mix = structuredClone(preset);
    const params = mix.layers[0].params;
    params.fire.distance = 0.3;
    params.burn.crackle = 0;
    const engine = new Engine({ sampleRate: rate, seed: mix.seed });
    engine.setMix(mix, 0);
    const left = new Float32Array(2 * rate),
      right = left.slice();
    engine.render(left, right, left.length);
    let peak = 0;
    for (let i = 0; i < left.length; i++) {
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    }
    peaks[id] = 20 * Math.log10(peak);
    expect(peaks[id], id).toBeLessThan(-1);
  }
  const dir = process.env.HP_FIRE_GATE_REPORT;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "near-bed.json"), JSON.stringify(peaks, null, 2));
  }
});
