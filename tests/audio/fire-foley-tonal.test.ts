// Acoustic measurements of the pendulum, glottal pulses and kettle phases.
import { expect, test } from "bun:test";
import { Rng } from "../../packages/engine/src/dsp/rng";
import { Clock } from "../../packages/engine/src/fire/foley/clock";
import { Kettle } from "../../packages/engine/src/fire/foley/kettle";
import { Purr } from "../../packages/engine/src/fire/foley/purr";
import { centroid, spectrum } from "../../tools/audio-analysis";

const rate = 48000;

function render(voice: Clock | Purr | Kettle, seconds: number) {
  const pcm = new Float32Array(seconds * rate);
  const mid = new Float64Array(128),
    side = new Float64Array(128);
  for (let frame = 0; frame < pcm.length; frame += mid.length) {
    const count = Math.min(mid.length, pcm.length - frame);
    mid.fill(0);
    side.fill(0);
    voice.mix(frame, mid, side, 0, count, 1);
    pcm.set(mid.subarray(0, count), frame);
  }
  return pcm;
}

function band(power: Float64Array, low: number, high: number) {
  const hz = rate / (2 * (power.length - 1));
  let energy = 0;
  let peak = 0;
  let frequency = 0;
  for (let k = Math.ceil(low / hz); k <= Math.floor(high / hz); k++) {
    energy += power[k];
    if (power[k] > peak) {
      peak = power[k];
      frequency = k * hz;
    }
  }
  return { energy, peak, frequency };
}

test("clock onsets follow the bounded absolute grid and alternate in spectral centroid", () => {
  const clock = new Clock(rate, new Rng(73));
  const audio = render(clock, 20);
  let min = Infinity;
  let max = 0;
  let last = 0;
  for (let n = 0; n < 20; n++) {
    let i = Math.max(0, n * rate - 100);
    while (i < n * rate + 100 && Math.abs(audio[i]) < 0.0001) i++;
    expect(Math.abs(i - clock.tickFrame(n))).toBeLessThan(3);
    if (n > 0) {
      min = Math.min(min, i - last);
      max = Math.max(max, i - last);
    }
    last = i;
  }
  expect(min).toBeGreaterThanOrEqual(rate * 0.997);
  expect(max).toBeLessThanOrEqual(rate * 1.003);
  const a = audio.subarray(0, 8192);
  const b = audio.subarray(clock.tickFrame(1), clock.tickFrame(1) + 8192);
  const high = centroid(a, a, rate);
  const low = centroid(b, b, rate);
  expect(high / low).toBeGreaterThan(1.05);
  console.info(
    "clock onset spacing frames, tick/tock centroid Hz",
    min,
    max,
    high,
    low,
  );
});

test("purr has a fundamental and harmonics in both breathing directions with finite endpoints", () => {
  const purr = new Purr(rate, new Rng(73));
  purr.start(rate, 20);
  const audio = render(purr, 22);
  for (const time of [2, 4.1]) {
    const start = Math.round(time * rate);
    const power = spectrum(audio.subarray(start, start + 65536), 65536);
    const f = band(power, 15, 30).frequency;
    expect(f).toBeGreaterThanOrEqual(21);
    expect(f).toBeLessThanOrEqual(27);
    const floor = band(power, 31, 35).peak;
    const harmonics = [2, 3].map(
      (n) => 10 * Math.log10(band(power, n * f - 3, n * f + 3).peak / floor),
    );
    for (const db of harmonics) expect(db).toBeGreaterThan(12);
    console.info(
      "purr fundamental Hz, harmonics dB above local floor",
      f,
      harmonics,
    );
  }
  expect(audio.subarray(0, rate).every((x) => x === 0)).toBe(true);
  expect(audio.subarray(21 * rate).every((x) => x === 0)).toBe(true);
});

test("kettle bubbles accelerate, boil builds, whistle concentrates and cooling fades to silence", () => {
  const kettle = new Kettle(rate, new Rng(73));
  kettle.start(0, 12, 30, 8, 4);
  const audio = render(kettle, 55);
  const section = (start: number, seconds: number) =>
    audio.subarray(
      Math.round(start * rate),
      Math.round((start + seconds) * rate),
    );
  function bubbles(start: number) {
    let last = -Infinity;
    let count = 0;
    for (const [i, x] of section(start, 3).entries()) {
      if (Math.abs(x) < 0.001) continue;
      if (i - last > 100) count++;
      last = i;
    }
    return count;
  }
  const early = bubbles(0);
  const late = bubbles(9);
  expect(late).toBeGreaterThan(early * 1.5);
  const energy = (start: number, low: number, high: number) =>
    band(spectrum(section(start, 1)), low, high).energy;
  const boilRise =
    10 * Math.log10(energy(40, 200, 1500) / energy(13, 200, 1500));
  const whistleRise =
    10 * Math.log10(energy(48, 2500, 3500) / energy(40, 2500, 3500));
  const coolFall =
    10 * Math.log10(energy(50, 200, 3500) / energy(53, 200, 3500));
  const peak = band(spectrum(section(48, 1)), 0, 16000).frequency;
  expect(boilRise).toBeGreaterThan(15);
  expect(whistleRise).toBeGreaterThan(12);
  expect(coolFall).toBeGreaterThan(10);
  expect(peak).toBeGreaterThan(2500);
  expect(peak).toBeLessThan(3500);
  expect(section(54, 1).every((x) => x === 0)).toBe(true);
  console.info(
    "kettle bubbles per 3 s, boil and whistle rise dB, cooling fall dB, peak Hz",
    early,
    late,
    boilRise,
    whistleRise,
    coolFall,
    peak,
  );
  kettle.start(0, 12, 30, 8, 4);
  kettle.start(rate, 1, 1, 1, 1);
  expect(kettle.end).toBe(5 * rate);
});
