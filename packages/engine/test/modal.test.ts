// Seeded modal spectra, ring times and bank activation.
import { expect, test } from "bun:test";
import { spectrum } from "../../../tools/audio-analysis";
import { ModalBank, modalSurfaces, surfaceModes } from "../src/drops/modal";

function uniformQuantiles(unit: number[]) {
  unit.sort((a, b) => a - b);
  for (const q of [0.1, 0.25, 0.5, 0.75, 0.9]) {
    expect(Math.abs(unit[Math.floor(q * unit.length)] - q)).toBeLessThan(0.055);
  }
  expect(unit[0]).toBeGreaterThanOrEqual(-1e-8);
  expect(unit[unit.length - 1]).toBeLessThanOrEqual(1 + 1e-8);
}

test("1,000 seeded plates follow the aspect-ratio law and omit every mode above 4 kHz", () => {
  const fundamentals: number[] = [];
  const ratios: number[] = [];
  for (let seed = 0; seed < 1000; seed++) {
    const modes = surfaceModes("window", seed);
    const f11 = modes[0].frequency;
    // The (2,1) mode is second throughout the specified aspect interval.
    const ar = Math.sqrt(3 / (modes[1].frequency / f11 - 1) - 1);
    fundamentals.push(Math.log(f11 / 400) / Math.log(900 / 400));
    ratios.push((ar - 1.2) / 0.8);
    const expected = [
      [1, 1],
      [2, 1],
      [1, 2],
      [2, 2],
      [3, 1],
      [1, 3],
    ]
      .map(([m, n]) => (f11 * (m * m + (n * ar) ** 2)) / (1 + ar * ar))
      .filter((f) => f <= 4000)
      .sort((a, b) => a - b);
    expect(modes).toHaveLength(expected.length);
    modes.forEach(({ frequency, tau }, i) => {
      expect(frequency).toBeCloseTo(expected[i], 7);
      expect(tau).toBeCloseTo(
        Math.min(0.15, Math.max(0.02, 0.12 * (800 / frequency) ** 0.8)),
        7,
      );
    });
  }
  uniformQuantiles(fundamentals);
  uniformQuantiles(ratios);
});

test("1,000 seeds preserve modal counts, frequency distributions, minimum spacing, and ring times", () => {
  for (const name of modalSurfaces) {
    const frequencies: number[] = [],
      taus: number[] = [],
      knocks: number[] = [];
    for (let seed = 0; seed < 1000; seed++) {
      const modes = surfaceModes(name, seed);
      const weights = modes.map((m) => m.weight);
      expect(weights.reduce((sum, w) => sum + w * w, 0)).toBeCloseTo(1, 12);
      expect(
        Math.min(...weights) / Math.max(...weights),
      ).toBeGreaterThanOrEqual(0.3);
      if (name === "window") continue;
      expect(modes).toHaveLength(
        { metal: 10, canvas: 4, umbrella: 3, wood: 2 }[name],
      );
      modes.forEach(({ frequency: f, tau }, i) => {
        if (name === "metal") {
          frequencies.push(Math.log(f / 200) / Math.log(3500 / 200));
          if (i)
            expect(f / modes[i - 1].frequency).toBeGreaterThanOrEqual(1.06);
          expect(tau).toBeCloseTo(
            Math.min(0.4, Math.max(0.08, 0.4 * (300 / f) ** 0.6)),
            7,
          );
        } else if (name === "canvas") {
          frequencies.push(Math.log(f / 80) / Math.log(400 / 80));
          if (i)
            expect(f / modes[i - 1].frequency).toBeGreaterThanOrEqual(1.15);
          taus.push((tau - 0.03) / 0.03);
        } else if (name === "umbrella") {
          frequencies.push((f - 150) / 200);
          taus.push((tau - 0.008) / 0.012);
        } else if (i === 0) {
          knocks.push((f - 90) / 90);
          expect(tau).toBe(0.025);
        } else {
          frequencies.push(Math.log(f / 200) / Math.log(1200 / 200));
          taus.push((tau - 0.01) / 0.015);
        }
      });
    }
    for (const samples of [frequencies, taus, knocks])
      if (samples.length) uniformQuantiles(samples);
  }
});

test("a disabled bank discards both its ringing state and queued impacts", () => {
  for (const name of modalSurfaces) {
    const l = new Float64Array(128),
      r = l.slice(),
      bank = new ModalBank(name, 48000, 1);
    bank.hit(127, 1, 1, 0);
    bank.render(l, r, 1, 1, 1);
    expect(l[127]).not.toBe(0);
    l.fill(0);
    r.fill(0);
    bank.hit(127, 1, 1, 0);
    bank.render(l, r, 0.02, 1, 1);
    bank.render(l, r, 0.01, 1, 1);
    bank.render(l, r, 1, 1, 0);
    expect(l.every((x) => x === 0)).toBe(true);
    expect(r.every((x) => x === 0)).toBe(true);
  }
});

test("rivulet noise persists between drops and concentrates energy at 2–6 kHz", () => {
  const bank = new ModalBank("window", 48000, 12);
  const buffer = new Float32Array(48000);
  const l = new Float64Array(128),
    r = l.slice();
  for (let n = 0; n < buffer.length; n += 128) {
    l.fill(0);
    r.fill(0);
    bank.render(l, r, 1, 1, 1);
    buffer.set(l.subarray(0, Math.min(128, buffer.length - n)), n);
  }
  const power = spectrum(buffer);
  let below = 0,
    band = 0,
    above = 0;
  for (let i = 0; i < power.length; i++) {
    const f = (i * 48000) / 8192;
    if (f < 2000) below += power[i];
    else if (f <= 6000) band += power[i];
    else above += power[i];
  }
  expect(band).toBeGreaterThan(3 * below);
  expect(band).toBeGreaterThan(above);
});

test("wood's impulse rings with the seeded frequencies, e-fold times and normalized mode gains", () => {
  const rate = 48000,
    seed = 41;
  const bank = new ModalBank("wood", rate, seed);
  const modes = surfaceModes("wood", seed);
  const l = new Float64Array(128),
    r = l.slice();
  bank.hit(0, 0.6, 0.1, 0);
  let scale = 0;
  for (let base = 0; base < rate * 0.15; base += 128) {
    l.fill(0);
    r.fill(0);
    bank.render(l, r, 1, 1, 0);
    for (let i = 0; i < 128; i++) {
      const n = base + i;
      const response = modes.reduce(
        (sum, m) =>
          sum +
          0.5 *
            m.weight *
            Math.exp(-n / (m.tau * rate)) *
            Math.sin((2 * Math.PI * m.frequency * (n + 1)) / rate),
        0,
      );
      if (!n) scale = l[i] / response;
      expect(scale).toBeGreaterThan(0);
      expect(Math.abs(l[i] / scale - response)).toBeLessThan(0.00015);
      expect(r[i]).toEqual(l[i]);
    }
  }
});
