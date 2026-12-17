// End-to-end modal surface spectra, reference levels, and decay.
import { expect, test } from "bun:test";
import { Engine, type EngineOptions } from "../../packages/engine/src/index";
import { createDefaultScene } from "../../packages/scene/src/index";
import { centroid, levels, spectrum } from "../../tools/audio-analysis";

const rate = 48000;
function setup(
  solo: NonNullable<EngineOptions["solo"]>,
  closeness = 20 / (4 + 90 * 0.5 ** 1.6),
) {
  const scene = createDefaultScene(1);
  scene.rain.closeness = closeness;
  scene.rain.distance = 0;
  const engine = new Engine({ sampleRate: rate, seed: scene.seed, solo });
  engine.setScene(scene, 0);
  return engine;
}

for (const [solo, low, high] of [
  ["wood", 90, 1100],
  ["canvas", 80, 650],
  ["umbrella", 150, 650],
  ["metal", 400, 2600],
  ["window", 600, 3500],
  ["gutter", 500, 1600],
] as const) {
  test(`${solo} solo has its reference level and spectral signature`, () => {
    const engine = setup(solo);
    const left = new Float32Array(30 * rate);
    const right = new Float32Array(left.length);
    engine.render(left, right, left.length);
    const stats = levels(left, right);
    expect(Math.abs(stats.rms - (solo === "gutter" ? -38 : -30))).toBeLessThan(
      2,
    );
    expect(Math.abs(stats.peak - (solo === "gutter" ? -20 : -12))).toBeLessThan(
      3,
    );
    const hz = centroid(left, right, rate);
    expect(hz).toBeGreaterThan(low);
    expect(hz).toBeLessThan(high);
  });
}

test("glass rivulet carries 2–6 kHz energy between impacts", () => {
  const engine = setup("window", 0);
  const left = new Float32Array(2 * rate);
  engine.render(left, new Float32Array(left.length), left.length);
  expect(engine.drops.primaryCount).toBe(0);
  const power = spectrum(left);
  let band = 0;
  let total = 0;
  for (let k = 0; k < power.length; k++) {
    const hz = (k * rate) / (2 * (power.length - 1));
    if (hz >= 2000 && hz <= 6000) band += power[k];
    total += power[k];
  }
  expect(band / total).toBeGreaterThan(0.5);
});

test("metal still rings after a short umbrella impact has decayed", () => {
  function decay(solo: "metal" | "umbrella") {
    const engine = setup(solo, 1);
    engine.setParams({ rain: { intensity: 1 } }, 0);
    const left = new Float32Array(4 * rate),
      right = new Float32Array(left.length);
    engine.render(left, right, left.length);
    const before = levels(left, right).rms;
    engine.setParams({ rain: { closeness: 0 } }, 0);
    engine.render(left, right, rate / 4);
    return (
      levels(
        left.subarray(rate / 8, rate / 4),
        right.subarray(rate / 8, rate / 4),
      ).rms - before
    );
  }
  expect(decay("metal")).toBeGreaterThan(decay("umbrella") + 20);
});
