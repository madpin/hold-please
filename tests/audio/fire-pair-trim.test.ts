// Stereo isolation and time-resolved pair trim measurements.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Engine } from "../../packages/engine/src/index";
import { MIX_PRESETS, type Mix } from "../../packages/scene/src/index";

const rate = 48000;
const trim = 10 ** (-3 / 20);
const report: Record<string, unknown> = {};
afterAll(() => {
  const dir = process.env.HP_FIRE_GATE_REPORT;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "pair.json"), JSON.stringify(report, null, 2));
  }
});
function scene() {
  const mix = structuredClone(MIX_PRESETS["mix/hearth-rain"]);
  mix.shared.env.space = "none";
  mix.shared.env.reverb = 0;
  mix.shared.wind.speed = 0;
  mix.shared.wind.gustiness = 0;
  for (const layer of mix.layers) layer.gain = -16;
  return mix;
}
function start(mix: Mix) {
  const engine = new Engine({ sampleRate: rate, seed: mix.seed });
  engine.setMix(mix, 0);
  return engine;
}
function render(engine: Engine, frames: number) {
  const l = new Float32Array(frames),
    r = l.slice();
  engine.render(l, r, frames);
  return [l, r];
}
function gain(engine: Engine, reference: Engine, frames: number) {
  const pair = render(engine, frames),
    solo = render(reference, frames);
  let pairedPower = 0,
    soloPower = 0;
  for (let ch = 0; ch < 2; ch++)
    for (let i = 0; i < frames; i++) {
      pairedPower += pair[ch][i] ** 2;
      soloPower += solo[ch][i] ** 2;
    }
  return Math.sqrt(pairedPower / soloPower);
}
for (const measured of ["rain", "fire"] as const) {
  test(`-3 dB on ${measured}, released over one second after removal`, () => {
    const mix = scene(),
      other = measured === "rain" ? "fire" : "rain";
    for (const layer of mix.layers) layer.mute = layer.type === other;
    const solo = structuredClone(mix);
    solo.layers = solo.layers.filter((l) => l.type === measured);
    const paired = start(mix),
      reference = start(solo);
    render(paired, rate);
    render(reference, rate);
    const pairedDb = 20 * Math.log10(gain(paired, reference, rate / 2));
    expect(Math.abs(pairedDb + 3)).toBeLessThan(0.1);
    paired.removeLayer(other);
    let maxErrorDb = 0;
    const envelopeDb = [];
    for (let i = 0; i < 12; i++) {
      const db = 20 * Math.log10(gain(paired, reference, rate / 10));
      const expected =
        20 * Math.log10(trim + (1 - trim) * Math.min(1, (i + 0.5) / 10));
      maxErrorDb = Math.max(maxErrorDb, Math.abs(db - expected));
      envelopeDb.push(db);
    }
    report[measured] = { pairedDb, envelopeDb, maxErrorDb };
    expect(maxErrorDb).toBeLessThan(0.1);
  }, 15_000);
}
test("muting an audible fire preserves the paired rain samples", () => {
  const mix = scene(),
    muted = structuredClone(mix);
  for (const layer of muted.layers) layer.mute = layer.type === "fire";
  const quiet = structuredClone(mix);
  for (const layer of quiet.layers) if (layer.type === "fire") layer.gain -= 6;
  const pair = start(mix),
    quietPair = start(quiet),
    rainOnly = start(muted);
  // Two fire levels isolate the rain even while the 200 ms mute fade is audible.
  const scale = 10 ** (-6 / 20);
  let maxResidual = 0,
    maxDelta = 0,
    audibleDifference = 0;
  for (const phase of ["before", "fade", "after"] as const) {
    if (phase === "fade") {
      pair.setLayer("fire", -16, true);
      quietPair.setLayer("fire", -22, true);
    }
    const frames = phase === "fade" ? rate / 2 : rate;
    const full = render(pair, frames),
      quietMix = render(quietPair, frames),
      reference = render(rainOnly, frames);
    for (let ch = 0; ch < 2; ch++)
      for (let i = 0; i < frames; i++) {
        const isolated = (quietMix[ch][i] - scale * full[ch][i]) / (1 - scale);
        maxResidual = Math.max(
          maxResidual,
          Math.abs(isolated - reference[ch][i]),
        );
        const delta = Math.abs(full[ch][i] - reference[ch][i]);
        if (phase === "before")
          audibleDifference = Math.max(audibleDifference, delta);
        if (phase === "after") maxDelta = Math.max(maxDelta, delta);
      }
  }
  report.mute = { maxDelta, maxResidual, audibleDifference };
  expect(audibleDifference).toBeGreaterThan(0.001);
  expect(maxResidual).toBeLessThan(1e-6);
  expect(maxDelta).toBeLessThan(1e-6);
}, 15_000);
