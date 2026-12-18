// Quarter-wave tuning, wind glide and chimney levels.
import { expect, test } from "bun:test";
import { hash, Rng } from "../../packages/engine/src/dsp/rng";
import { Engine } from "../../packages/engine/src/engine";
import { createBuses, createDrive } from "../../packages/engine/src/fire/drive";
import { FireEventRing } from "../../packages/engine/src/fire/events";
import { createFlue } from "../../packages/engine/src/fire/flue";
import { FIRE_BASE, FIRE_CODES } from "../../packages/engine/src/fire/ids";
import { FIRE_COMPONENTS } from "../../packages/engine/src/fire/registry";
import { BLOCK } from "../../packages/engine/src/fire/trims";
import { FireVoice } from "../../packages/engine/src/fire/voice";
import { FIRE_PRESETS } from "../../packages/scene/src";
import { welchPsd } from "../../tools/fire-metrics";

function source(rate: number, length = 4) {
  const seed = 102;
  const component = createFlue({
    rate,
    seed,
    quality: 2,
    ring: new FireEventRing(),
    rng: (offset, index) =>
      new Rng(hash(seed, FIRE_BASE + FIRE_CODES.flue + offset, index)),
  });
  const d = createDrive(rate, seed, 2, true);
  d.d.hasFlue = true;
  d.p.flue = { draft: 0, moan: 0.5, length };
  d.windGust = 0.5;
  d.windSpeed = 0.6;
  const bus = createBuses();
  function block() {
    bus.air.mid.fill(0);
    component.block(d);
    if (component.gate.active) {
      component.gate.step();
      component.render(d, bus);
    }
    d.frame += BLOCK;
    return bus.air.mid;
  }
  return { d, component, block };
}

for (const length of [2.5, 4, 8, 12]) {
  test(`wind-excited odd harmonics of a ${length} m flue`, () => {
    const rate = 4096;
    const fixture = source(rate, length);
    const samples = new Float64Array(64 * rate);
    for (let i = 0; i < samples.length; i += BLOCK)
      samples.set(fixture.block(), i);
    const { psd, binHz } = welchPsd(samples, rate, { segment: 32768 });
    const peaks: number[] = [];
    for (const partial of [1, 3, 5]) {
      const target = (130 * partial) / length;
      let peak = Math.round((0.85 * target) / binHz);
      for (let i = peak + 1; i <= (1.15 * target) / binHz; i++)
        if (psd[i] > psd[peak]) peak = i;
      peaks.push(peak * binHz);
      expect(Math.abs((peak * binHz) / target - 1)).toBeLessThan(0.03);
    }
    if (process.env.HP_F6_REPORT) console.log({ length, peaks });
  });
}

test("gust gain follows a quarter-hertz glide; still air, muted moan and missing chimneys are silent", () => {
  const rate = 16000;
  const steady = source(rate),
    rising = source(rate);
  steady.d.windGust = rising.d.windGust = 0;
  let index = 0,
    sumLow = 0,
    sumHigh = 0,
    ratioAtTau = 0;
  const tau = Math.round(rate / (2 * Math.PI * 0.25));
  for (let block = 0; block < (rate * 16) / BLOCK; block++) {
    if (block * BLOCK >= 8 * rate) rising.d.windGust = 1;
    const low = steady.block(),
      high = rising.block();
    for (let i = 0; i < BLOCK; i++, index++) {
      if (index === 8 * rate + tau) ratioAtTau = high[i] / low[i];
      if (index > 15 * rate) {
        sumLow += low[i] ** 2;
        sumHigh += high[i] ** 2;
      }
    }
  }
  expect(ratioAtTau).toBeCloseTo(1 + 3 * (1 - Math.exp(-1)), 2);
  expect(Math.sqrt(sumHigh / sumLow)).toBeCloseTo(4, 3);
  if (process.env.HP_F6_REPORT)
    console.log({
      ratioAtTau,
      gustDb: 10 * Math.log10(sumHigh / sumLow),
      lowRms: Math.sqrt(sumLow / (rate - 1)),
      highRms: Math.sqrt(sumHigh / (rate - 1)),
    });
  for (const off of ["wind", "moan", "housing", "quality"]) {
    const fixture = source(rate);
    if (off === "wind") fixture.d.windSpeed = 0;
    if (off === "moan") fixture.d.p.flue.moan = 0;
    if (off === "housing") fixture.d.d.hasFlue = false;
    if (off === "quality") fixture.d.quality = 0;
    expect(fixture.block().every((x) => x === 0)).toBe(true);
    expect(fixture.component.gate.active).toBe(false);
  }
});

test("wood-stove flue sits at least 12 dB below the bed at 1.5 m", () => {
  const rate = 48000;
  const energies = ["flue", "bed"].map((id) => {
    const v = new FireVoice(
      { rate, seed: 102, quality: 2 },
      FIRE_COMPONENTS.filter((spec) => spec.id === id || spec.id === "gust"),
    );
    v.setParams(FIRE_PRESETS["fire/wood-stove"].layers[0].params, 0);
    v.setParams(
      {
        fire: { distance: 1.5 },
        stove: { door: 0 },
        flue: { moan: 0.5, length: 4 },
      },
      0,
    );
    let sum = 0;
    for (let frame = 0; frame < 16 * rate; frame += BLOCK) {
      v.drive.windSpeed = 0.6;
      v.block({
        frame,
        timeSec: frame / rate,
        windGust: 0.5,
        rainPresent: false,
        rainLevel: 0,
        layerGain: 1,
        quality: 2,
      });
      if (frame > rate) for (const x of v.fireMid) sum += x * x;
    }
    return sum;
  });
  const ratio = 10 * Math.log10(energies[0] / energies[1]);
  if (process.env.HP_F6_REPORT) console.log({ flueToBedDb: ratio });
  expect(ratio).toBeLessThanOrEqual(-12);
  expect(ratio).toBeGreaterThan(-24);
});

test("shared wind enables the chimney in an engine mix with matching gust and fire seeds", () => {
  const rate = 16000;
  const mix = structuredClone(FIRE_PRESETS["fire/wood-stove"]);
  mix.shared.wind.speed = 0;
  mix.layers[0].params.flue.moan = 1;
  const chimney = new Engine({ sampleRate: rate, seed: mix.seed });
  const muted = new Engine({ sampleRate: rate, seed: mix.seed });
  chimney.setMix(mix, 0);
  muted.setMix(mix, 0);
  muted.setFireParams({ flue: { moan: 0 } }, 0);
  const a = new Float32Array(2 * rate),
    b = a.slice(),
    r = a.slice();
  chimney.render(a, r, a.length);
  muted.render(b, r, b.length);
  expect(a).toEqual(b);
  for (const engine of [chimney, muted])
    engine.setParams({ wind: { speed: 0.6 } }, 0);
  chimney.render(a, r, a.length);
  muted.render(b, r, b.length);
  let peakDifference = 0;
  for (let i = rate; i < a.length; i++)
    peakDifference = Math.max(peakDifference, Math.abs(a[i] - b[i]));
  expect(peakDifference).toBeGreaterThan(0.001);
});

test("live tube-length edits glide away from the previous tuning", () => {
  const steady = source(48000),
    edited = source(48000);
  for (let b = 0; b < 375; b++) {
    steady.block();
    edited.block();
  }
  edited.d.p.flue.length = 12;
  const before = steady.block(),
    after = edited.block();
  expect(Math.abs(after[0] - before[0])).toBeLessThan(1e-6);
  let largest = 0;
  for (let b = 0; b < 375; b++) {
    const block = edited.block();
    for (const x of block) largest = Math.max(largest, Math.abs(x));
  }
  expect(largest).toBeGreaterThan(0.001);
  expect(largest).toBeLessThan(0.5);
});
