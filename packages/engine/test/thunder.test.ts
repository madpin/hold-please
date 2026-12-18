// Lightning channel, thinning and isolated thunder measurements.
import { expect, test } from "bun:test";
import { centroid, levels, spectrum } from "../../../tools/audio-analysis";
import { Rng } from "../src/dsp/rng";
import {
  acceptStrike,
  effectiveThunderRate,
  resolveStrike,
  type ThunderScene,
} from "../src/thunder/strike";
import { ThunderVoice } from "../src/thunder/voice";

const scene: ThunderScene = {
  rain: { intensity: 0.6 },
  env: { temperature: 20 },
  thunder: {
    distance: 3,
    rate: 2,
    power: 0.6,
    spread: 0,
    roll: 0.5,
    delayMode: "realistic",
  },
};
const candidate = {
  u: 0.1,
  z: 0,
  beta: 0.65,
  bearing: 0.7,
  strokes: 2,
  seed: 2,
};
test("an hour of thinning is monotonic and follows intensity", () => {
  const rng = new Rng(51);
  const higher = { ...scene, thunder: { ...scene.thunder, rate: 6 } };
  const off = { ...scene, thunder: { ...scene.thunder, rate: 0 } };
  for (const intensity of [0.2, 0.6, 1]) {
    let count = 0;
    for (let i = 0; i < 1800; i++) {
      const c = { ...candidate, u: rng.uniform() };
      const low = acceptStrike(c, scene, intensity);
      if (low) {
        expect(acceptStrike(c, higher, intensity)).toBe(true);
        count++;
      }
      expect(acceptStrike(c, off, intensity)).toBe(false);
    }
    const p = effectiveThunderRate(scene, intensity / 0.6) / 60;
    expect(Math.abs(count - 1800 * p)).toBeLessThan(
      4 * Math.sqrt(1800 * p * (1 - p)),
    );
  }
  expect(effectiveThunderRate(scene, 0)).toBe(0.1);
  expect(effectiveThunderRate(scene, 1)).toBe(2);
  expect(effectiveThunderRate(scene, 3)).toBe(5);
});
test("200 channels conserve energy and span short claps and outward rolls", () => {
  let shortest = 40,
    longOutward = 0;
  for (let seed = 0; seed < 200; seed++) {
    const s = resolveStrike(
      { ...candidate, seed },
      { ...scene, thunder: { ...scene.thunder, distance: 12 } },
    );
    const p = s.plan;
    expect(p.count).toBeGreaterThanOrEqual(40);
    expect(p.count).toBeLessThanOrEqual(192);
    expect(
      p.energy.subarray(0, p.count).reduce((a, b) => a + b, 0),
    ).toBeCloseTo(1, 12);
    shortest = Math.min(shortest, p.duration);
    if (p.theta < Math.PI / 6 && p.max - p.min >= 0.8 * s.L) longOutward++;
  }
  expect(shortest).toBeLessThan(2);
  expect(longOutward).toBeGreaterThan(0);
});
function voice(
  distance: number,
  power = 0.6,
  beta = 0.65,
  roll = 0.5,
  mono = false,
) {
  const s = resolveStrike(
    { ...candidate, beta },
    { ...scene, thunder: { ...scene.thunder, distance, power, roll } },
  );
  const v = new ThunderVoice(48000);
  v.prepare(s, roll, power, mono);
  const samples = Float32Array.from(
    { length: Math.round(s.plan.duration * 48000) },
    () => v.next(),
  );
  return { s, v, samples, ...levels(samples, samples) };
}
test("rendered rumble calibration, power response, pan and roll", () => {
  const reference = voice(3, 1, 1);
  expect(Math.abs(reference.rms + 22)).toBeLessThan(2);
  const low = voice(3, 0.3),
    high = voice(3);
  expect(Math.abs(high.rms - low.rms - 6)).toBeLessThan(1);
  expect(Math.abs(high.peak - low.peak - 6)).toBeLessThan(1);
  expect(high.v.right).toBeGreaterThan(high.v.left);
  const mono = voice(3, 0.6, 0.65, 0.5, true);
  expect(mono.v.right).toBe(mono.v.left);
  expect(voice(12, 0.6, 0.65, 1).s.plan.duration).toBeGreaterThan(
    voice(0.5, 0.6, 0.65, 0).s.plan.duration,
  );
});
test("distance attenuates and darkens the rendered strike; only near arrivals crack", () => {
  let lastHz = Infinity,
    lastLevel = Infinity;
  const highBand = [];
  for (const d of [0.5, 1.5, 3, 12, 30]) {
    const { samples, s } = voice(d);
    const hz = centroid(samples, samples, 48000);
    expect(hz).toBeLessThan(lastHz);
    lastHz = hz;
    expect(s.level).toBeLessThan(lastLevel);
    lastLevel = s.level;
    expect(s.crackShare > 0).toBe(d < 3);
    const spectrumBins = spectrum(samples.subarray(0, 4800), 1024);
    const sum = (x: Float64Array) => x.reduce((a, b) => a + b, 0);
    highBand.push(sum(spectrumBins.subarray(9)) / sum(spectrumBins));
  }
  expect(highBand[0]).toBeGreaterThan(2 * highBand[3]);
});

test("removing a close crack preserves the strike's rumble energy", () => {
  const resolved = resolveStrike(candidate, {
    ...scene,
    thunder: { ...scene.thunder, distance: 0.5 },
  });
  const indoor = new ThunderVoice(48000);
  const rumble = new ThunderVoice(48000);
  indoor.prepare(resolved, 0.5, 0.6, false);
  rumble.prepare({ ...resolved, crackShare: 0 }, 0.5, 0.6, false);
  const scale = Math.sqrt(1 - resolved.crackShare);
  let residual = 0;
  let energy = 0;
  for (let n = 0; n < 48000; n++) {
    const expected = rumble.next() * scale;
    const diff = indoor.next(0) - expected;
    residual += diff * diff;
    energy += expected * expected;
  }
  expect(energy).toBeGreaterThan(0);
  expect(residual / energy).toBeLessThan(1e-10);
});
