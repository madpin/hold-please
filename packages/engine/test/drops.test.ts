// Drop distributions, surface responses, scheduling and resonance measurements.
import { expect, test } from "bun:test";
import { centroid, levels, spectrum } from "../../../tools/audio-analysis";
import { canopyStep, DropBus } from "../src/drops/bus";
import {
  arrivalRate,
  diameter,
  lambda,
  SurfaceMix,
} from "../src/drops/physics";
import { DropVoice } from "../src/drops/voice";
import { Rng } from "../src/dsp/rng";
import type { EngineEvent } from "../src/engine";
import { EventRing } from "../src/events";

test("truncated Marshall–Palmer diameters follow the conditional mean", () => {
  const rng = new Rng(712);
  for (const [i, size] of [
    [0, 0.5],
    [0.5, 1],
    [1, 2],
  ]) {
    const k = lambda(i, size);
    expect(k).toBeCloseTo((4.1 * (0.2 * 250 ** i) ** -0.21) / size, 6);
    let sum = 0,
      min = 5,
      max = 0;
    for (let n = 0; n < 100000; n++) {
      const d = diameter(k, rng.uniform());
      sum += d;
      min = Math.min(d, min);
      max = Math.max(d, max);
    }
    expect(min).toBeGreaterThanOrEqual(0.5);
    expect(max).toBeLessThanOrEqual(5);
    expect(
      Math.abs(sum / 100000 - (0.5 + 1 / k - 4.5 / Math.expm1(4.5 * k))),
    ).toBeLessThan(0.01);
  }
});

test("Minnaert carrier peaks at 6.52 kHz and the prescribed chirp raises the spectral peak", () => {
  const voice = new DropVoice(48000, new Rng(1));
  const f = 3.26 / 0.0005;
  const damping = f * (0.043 + 0.0014 * Math.sqrt(f));
  voice.startBubble(0.0005);
  const wave = Float32Array.from({ length: 512 }, () => voice.next());
  function peak(removeRise: boolean) {
    const buffer = new Float32Array(8192);
    for (let n = 0; n < 512; n++) {
      // Invert the specified time warp to measure f0 across the damped impulse.
      const index = removeRise
        ? (2 * n) / (1 + Math.sqrt(1 + (0.4 * damping * n) / 48000))
        : n;
      const k = Math.floor(index),
        part = index - k;
      buffer[4096 + n] = wave[k] * (1 - part) + (wave[k + 1] ?? 0) * part;
    }
    const power = spectrum(buffer);
    return (power.indexOf(Math.max(...power)) * 48000) / 8192;
  }
  expect(Math.abs(peak(true) - f)).toBeLessThan(0.02 * f);
  expect(peak(false)).toBeGreaterThan(f * 1.02);
  expect(peak(false)).toBeLessThan(f * 1.2);
});

test("wetness approaches bounded canopy equilibria and asphalt initializes on activation", () => {
  for (const [hits, equilibrium] of [
    [2, 0.13],
    [20, 0.6],
    [60, 0.82],
  ]) {
    let w = 0;
    for (let i = 0; i < 1000; i++) {
      w = canopyStep(w, hits, 1);
      expect(w).toBeWithin(0, 1);
    }
    expect(Math.abs(w - equilibrium)).toBeLessThan(0.005);
  }
  const bus = new DropBus(48000, 1, 1);
  bus.configure({ surfaces: { asphalt: 0 } });
  bus.block(0, 0.2, 0, 1, 1);
  expect(bus.wet).toBeCloseTo(0.28);
  bus.configure({ surfaces: { asphalt: 1 } });
  bus.block(128, 1, 0, 1, 1);
  expect(bus.wet).toBe(0.7);
  bus.block(256, 1, 0, 1, 1);
  expect(bus.wet).toBeCloseTo(1 - 0.3 * Math.exp(-128 / 48000 / 60), 10);
  bus.block(384, 0, 0, 1, 1);
  expect(bus.wet).toBeCloseTo(
    (1 - 0.3 * Math.exp(-128 / 48000 / 60)) * Math.exp(-128 / 48000 / 300),
    10,
  );
});

test("effective weights preserve power, pick probabilities and the neutral floor", () => {
  const mix = new SurfaceMix();
  for (let n = 0; n <= 100; n++) {
    mix.targets.set([1, n / 100, 0.4]);
    mix.update(1);
    expect(
      mix.weights.reduce((p, w) => p + (w / mix.norm) ** 2, 0),
    ).toBeCloseTo(1, 12);
  }
  mix.targets.set([0.1, 0.2, 0]);
  mix.update(1);
  expect(mix.norm).toBe(1);
  expect(mix.pick(0.32)).toBe(0);
  expect(mix.pick(0.34)).toBe(1);
  expect(mix.centroid).toBeCloseTo((4500 + 2 * 3500) / 3);
  mix.targets.fill(0.001);
  mix.update(1);
  expect(mix.pick(0.5)).toBe(-1);
  expect(mix.centroid).toBe(3000);
});

test("Poisson primary counts and voice caps hold for each quality tier", () => {
  expect(arrivalRate(1, 1, 0)).toBe(94);
  expect(arrivalRate(1, 1, 0.5)).toBe(94 / 4);
  for (const quality of [0, 1, 2]) {
    const bus = new DropBus(12000, 17, quality, "plants");
    bus.configure({ rain: { closeness: 1 } });
    for (let n = 0; n < 60 * 12000; n += 128) bus.block(n, 1, 0, 1, 1);
    if (quality === 0) expect(bus.primaryCount).toBe(0);
    else
      expect(Math.abs(bus.primaryCount - 60 * 94)).toBeLessThan(
        3 * Math.sqrt(60 * 94),
      );
    expect(bus.peakVoices).toBeLessThanOrEqual(quality * 32);
    if (quality === 1) expect(bus.peakVoices).toBe(32);
  }
});

test("busy drop level and measured surface spectra respond to the mix", () => {
  const busMeasure = (
    water: number,
    plants: number,
    asphalt: number,
    distance = 0,
  ) => {
    const bus = new DropBus(48000, 1, 2);
    bus.configure({
      rain: { closeness: 1 },
      surfaces: { water, plants, asphalt },
    });
    const l = new Float32Array(48000 * 20),
      r = l.slice();
    for (let n = 0; n < l.length; n += 128) {
      bus.block(n, 1, distance, 0.7, 1);
      l.set(bus.left, n);
      r.set(bus.right, n);
    }
    return { hz: centroid(l, r, 48000), rms: levels(l, r).rms };
  };
  const plants = busMeasure(0, 1, 0),
    water = busMeasure(1, 0, 0),
    asphalt = busMeasure(0, 0, 1);
  expect(plants.hz).toBeWithin(700, 2500);
  expect(water.hz).toBeWithin(3000, 6000);
  expect(asphalt.hz).toBeWithin(6000, 8500);
  expect(busMeasure(1, 1, 1).rms).toBeWithin(-32, -30);
  expect(busMeasure(1, 1, 0).hz).toBeLessThan(water.hz);
  expect(busMeasure(0, 1, 0, 0.8).rms).toBeLessThan(plants.rms - 8);
});

test("visual ring drains once in frame order and owns event storage", () => {
  const ring = new EventRing(),
    out: EngineEvent[] = [];
  for (let n = 0; n < 150; n++) ring.emit("glassHit", n);
  expect(ring.drain(out)).toBe(128);
  expect(out.map((e) => e.frame)).toEqual(
    Array.from({ length: 128 }, (_, i) => i + 22),
  );
  for (let n = 0; n < 128; n++) ring.emit("gust", n);
  expect(out[0]).toEqual({ type: "glassHit", frame: 22 });
  expect(ring.drain([])).toBe(128);
  expect(ring.drain([])).toBe(0);
});

test("zero weights select neutral ground and wind skews the stereo impacts", () => {
  const ground = new DropBus(48000, 91, 2, "ground");
  const mixed = new DropBus(48000, 91, 2);
  const patch = {
    rain: { closeness: 1 },
    wind: { direction: 1 },
    surfaces: { water: 0, plants: 0, asphalt: 0, window: 0 },
  };
  ground.configure(patch);
  mixed.configure(patch);
  let l = 0,
    r = 0,
    delta = 0;
  for (let n = 0; n < 48000 * 3; n += 128) {
    ground.block(n, 1, 0, 1, 1);
    mixed.block(n, 1, 0, 1, 1);
    for (let i = 0; i < 128; i++) {
      l += ground.left[i] ** 2;
      r += ground.right[i] ** 2;
      delta +=
        Math.abs(ground.left[i] - mixed.left[i]) +
        Math.abs(ground.right[i] - mixed.right[i]);
    }
  }
  expect(l).toBeGreaterThan(0);
  expect(r).toBeGreaterThan(l * 2);
  expect(delta).toBe(0);
});

test("environment floors precede multipliers, selection and power normalization", () => {
  const mix = new SurfaceMix();
  mix.targets.fill(0);
  mix.targets[0] = 1;
  mix.floors[3] = 0.5;
  mix.multipliers[3] = 1.6;
  mix.multipliers[0] = 0.3;
  mix.update(1);
  expect(mix.weights[3]).toBe(0.8);
  expect(mix.total).toBeCloseTo(1.1);
  expect(mix.pick(0.25)).toBe(0);
  expect(mix.pick(0.3)).toBe(3);
  expect(mix.centroid).toBeCloseTo((0.3 * 4500 + 0.8 * 3000) / 1.1);
  mix.targets[3] = 1;
  mix.update(1);
  expect(mix.norm).toBeCloseTo(Math.hypot(1.6, 0.3));
  mix.floors[3] = 0;
  mix.multipliers[3] = 1;
  mix.targets[3] = 0.02;
  for (let n = 0; n < 1000; n++) mix.update(0.1);
  expect(mix.weights[3]).toBe(0.02);
});
