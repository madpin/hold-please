import { expect, test } from "bun:test";
import { centroid, levels, spectrum } from "../../../tools/audio-analysis";
import { Engine, type EngineEvent } from "../src/engine";
import { EventRing } from "../src/events";
import { WindBus } from "../src/wind";

const rate = 48000;

function render(
  speed: number,
  gustiness: number,
  howl = 0.1,
  rustle = 0.3,
  curve = 0.5,
  seconds = 4,
) {
  const bus = new WindBus(rate, 1, new EventRing());
  bus.configure({
    wind: { speed, gustiness, howl, rustle },
    director: { windCoupling: 0 },
  });
  const samples = new Float32Array(rate * seconds);
  for (let frame = 0; frame < samples.length; frame++) {
    if (!(frame % 128)) bus.block(frame, 1, 1, 0, curve);
    samples[frame] = bus.next();
  }
  return samples;
}

function band(samples: Float32Array, low: number, high: number): number {
  const power = spectrum(samples);
  let energy = 0;
  for (let i = Math.ceil((low * 8192) / rate); i <= (high * 8192) / rate; i++)
    energy += power[i];
  return energy;
}

test("wind gains and spectral centroids increase from calm through stormy", () => {
  let prevLevel = -Infinity;
  let prevCenter = 0;
  for (const [speed, gustiness] of [
    [0.1, 0.1],
    [0.35, 0.4],
    [0.8, 0.9],
  ]) {
    const samples = render(speed, gustiness);
    const level = levels(samples, samples);
    const center = centroid(samples, samples, rate);
    expect(level.rms).toBeGreaterThan(prevLevel + 3);
    expect(center).toBeGreaterThan(prevCenter + 30);
    prevLevel = level.rms;
    prevCenter = center;
  }
});

test("wind reference level and crest at speed 0.2 and constant gust 0.5", () => {
  const reference = render(0.2, 1, 0.1, 0.3, 1, 20);
  const { rms, peak } = levels(reference, reference);
  expect(Math.abs(rms + 34)).toBeLessThan(1);
  expect(Math.abs(peak + 18)).toBeLessThan(1);
});

test("howl and rustle add energy in their respective bands", () => {
  const plain = render(0.8, 0.9, 0, 0);
  expect(band(render(0.8, 0.9, 1, 0), 400, 1200)).toBeGreaterThan(
    2 * band(plain, 400, 1200),
  );
  expect(band(render(0.8, 0.9, 0, 1), 2000, 16000)).toBeGreaterThan(
    4 * band(plain, 2000, 16000),
  );
});

test("storm coupling drives wind bandpass, Q and bed pan", () => {
  const wind = new WindBus(rate, 42, new EventRing());
  wind.configure({
    wind: { speed: 0.8, gustiness: 1, direction: -1 },
    director: { windCoupling: 1 },
  });
  wind.block(0, 1, 1, 0.5, 1);
  expect(wind.u).toBeCloseTo(0.28);
  expect(wind.frequency).toBeCloseTo(316);
  expect(wind.q).toBeCloseTo(1.064);
  expect(wind.bedPan).toBeCloseTo(-0.084);
  wind.configure({ director: { windCoupling: 0 } });
  wind.block(128, 1, 1, 0.5, 1);
  expect(wind.u).toBeCloseTo(0.56);
});

test("gust candidates are thinned at zero depth and emit seeded events", () => {
  function gusts(gustiness: number) {
    const ring = new EventRing();
    const wind = new WindBus(rate, 42, ring);
    wind.configure({ wind: { gustiness } });
    for (let frame = 0; frame < 180 * rate; frame += 128)
      wind.block(frame, 1, 1);
    const out: Parameters<EventRing["drain"]>[0] = [];
    ring.drain(out);
    return out;
  }
  expect(gusts(0)).toEqual([]);
  const events = gusts(1);
  expect(events.length).toBeGreaterThan(2);
  expect(events.every((e) => e.type === "gust")).toBe(true);
  expect(gusts(1)).toEqual(events);
});

test("wind direction skews the rendered rain bed", () => {
  function balance(direction: number) {
    const engine = new Engine({ sampleRate: rate, seed: 1, quality: 0 });
    engine.setParams({
      rain: { width: 0, distance: 0 },
      wind: { direction, speed: 1, gustiness: 1 },
      env: { reverb: 0 },
    });
    const left = new Float32Array(rate * 2);
    const right = new Float32Array(left.length);
    engine.render(left, right, left.length);
    return levels(right, right).rms - levels(left, left).rms;
  }
  expect(balance(1)).toBeGreaterThan(0.5);
  expect(balance(-1)).toBeLessThan(-0.5);
  expect(balance(0)).toBeCloseTo(0);
});

test("gusts and stereo renders agree across irregular render boundaries", () => {
  function renderChunks(chunk: number) {
    const engine = new Engine({ sampleRate: rate, seed: 2 });
    engine.setParams({
      wind: { speed: 0.8, gustiness: 1 },
      env: { listener: "indoors", space: "room" },
    });
    const left = new Float32Array(rate * 2);
    const right = new Float32Array(left.length);
    const events: EngineEvent[] = [];
    for (let i = 0; i < left.length; i += chunk) {
      const n = Math.min(chunk, left.length - i);
      engine.render(left.subarray(i, i + n), right.subarray(i, i + n), n);
      engine.drainEvents(events);
    }
    return { left, right, events };
  }
  const aligned = renderChunks(128);
  const irregular = renderChunks(173);
  expect(aligned.events.some((e) => e.type === "gust")).toBe(true);
  expect(irregular.events).toEqual(aligned.events);
  expect(irregular.left).toEqual(aligned.left);
  expect(irregular.right).toEqual(aligned.right);
});
