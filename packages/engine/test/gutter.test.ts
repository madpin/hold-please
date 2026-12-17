// Downpipe pitch, drip density and on/off response.
import { expect, test } from "bun:test";
import { centroid, levels } from "../../../tools/audio-analysis";
import { Gutter } from "../src/drops/gutter";

test("pipe length is scene-seeded and delay follows the temperature", () => {
  const lengths = new Set<number>();
  for (let seed = 0; seed < 1000; seed++) {
    const gutter = new Gutter(48000, seed);
    expect(gutter.lengthMeters).toBeWithin(0.5, 2);
    lengths.add(gutter.lengthMeters);
    for (const temperature of [-10, 15, 40]) {
      const expected =
        (96000 * gutter.lengthMeters) / (331.3 + 0.606 * temperature);
      expect(gutter.delaySamples(temperature)).toBeCloseTo(expected, 9);
    }
  }
  expect(lengths.size).toBeGreaterThan(990);
});

test("drips follow intensity and disabled blocks preserve the mix", () => {
  const rate = 8000;
  const seconds = 600;
  const l = new Float64Array(128),
    r = l.slice();
  for (const intensity of [0, 0.5, 1]) {
    const gutter = new Gutter(rate, 1289);
    for (let n = 0; n < seconds * rate; n += l.length)
      gutter.block(l, r, intensity, 1, 1, 15);
    const expected = seconds * (0.5 + 2.5 * intensity);
    expect(Math.abs(gutter.dripCount - expected)).toBeLessThan(
      3 * Math.sqrt(expected),
    );
    const count = gutter.dripCount;
    l.fill(0.125);
    r.fill(-0.25);
    for (let n = 0; n < rate; n += l.length)
      gutter.block(l, r, intensity, 0.02, 0.02, 15);
    expect(gutter.dripCount).toBe(count);
    expect(l.every((v) => v === 0.125)).toBe(true);
    expect(r.every((v) => v === -0.25)).toBe(true);
  }
});

test("reference gutter is reproducible and has a low-mid pipe tone", () => {
  const rate = 48000;
  const wave = (temperature: number) => {
    const gutter = new Gutter(rate, 1);
    const samples = new Float32Array(30 * rate);
    const l = new Float64Array(128),
      r = l.slice();
    for (let n = 0; n < samples.length; n += l.length) {
      l.fill(0);
      r.fill(0);
      gutter.block(l, r, 0.5, 1, 1, temperature);
      samples.set(l, n);
    }
    return samples;
  };
  const sample = wave(15);
  expect(Buffer.from(wave(15).buffer).equals(Buffer.from(sample.buffer))).toBe(
    true,
  );
  expect(Buffer.from(wave(40).buffer).equals(Buffer.from(sample.buffer))).toBe(
    false,
  );
  const level = levels(sample, sample);
  expect(level.rms).toBeWithin(-39, -37);
  expect(level.peak).toBeWithin(-21.5, -19.5);
  expect(centroid(sample, sample, rate)).toBeWithin(600, 1800);
});
