// Numeric accuracy, seeded randomness, and filter response tests.
import { expect, test } from "bun:test";
import { spectrum } from "../../../tools/audio-analysis";
import { Biquad } from "../src/dsp/biquad";
import { LN2 } from "../src/dsp/math";
import { Brown, Pink, ShotNoise, white } from "../src/dsp/noise";
import { patterRate } from "../src/engine";
import {
  cos,
  exp2,
  hash,
  log2,
  pow,
  Rng,
  sin,
  tanh,
  writeWav,
} from "../src/index";

test("deterministic math meets its documented error bounds", () => {
  let expError = 0;
  let logError = 0;
  let powError = 0;
  let angleError = 0;
  let tanhError = 0;
  for (let i = 0; i <= 50000; i++) {
    const t = i / 50000;
    const exponent = -1074 + 2097.999 * t;
    const reference = 2 ** exponent;
    const actual = exp2(exponent);
    if (reference >= 2 ** -1022)
      expError = Math.max(expError, Math.abs(actual / reference - 1));
    else
      expect(Math.abs(actual - reference)).toBeLessThanOrEqual(
        1e-8 * reference + Number.MIN_VALUE,
      );
    logError = Math.max(
      logError,
      Math.abs(log2(reference) - Math.log2(reference)),
    );
    const base = 2 ** (100 * t - 50);
    const y = 16 * ((2 * ((i * 13) % 521)) / 520 - 1);
    powError = Math.max(powError, Math.abs(pow(base, y) / base ** y - 1));
    const angle = 2e6 * t - 1e6;
    angleError = Math.max(
      angleError,
      Math.abs(sin(angle) - Math.sin(angle)),
      Math.abs(cos(angle) - Math.cos(angle)),
    );
    const x = 40 * t - 20;
    tanhError = Math.max(tanhError, Math.abs(tanh(x) - Math.tanh(x)));
  }
  expect(expError).toBeLessThan(1e-8);
  expect(logError).toBeLessThan(1e-7);
  expect(powError).toBeLessThan(1e-6);
  expect(angleError).toBeLessThan(1e-7);
  expect(tanhError).toBeLessThan(1e-8);
  expect(exp2(-1075)).toBe(0);
  expect(exp2(1024)).toBe(Infinity);
  expect(log2(0)).toBe(-Infinity);
  expect(log2(Infinity)).toBe(Infinity);
  expect(pow(0, 0)).toBe(1);
});

test("one million repeatable RNG outputs, uniform moments, and independent sub-seeds", () => {
  const a = new Rng(hash(123, 1, 0));
  const b = new Rng(hash(123, 1, 0));
  const c = new Rng(hash(123, 1, 1));
  const d = new Rng(hash(123, 2, 0));
  const count = 1_000_000;
  let sum = 0;
  let sumSq = 0;
  let covVoice = 0;
  let covLayer = 0;
  for (let i = 0; i < count; i++) {
    const x = a.uint32();
    if (x !== b.uint32()) throw new Error(`RNG mismatch at ${i}`);
    const value = (x >>> 8) / 16777216;
    sum += value;
    sumSq += value * value;
    covVoice += (value - 0.5) * (c.uniform() - 0.5);
    covLayer += (value - 0.5) * (d.uniform() - 0.5);
  }
  const mean = sum / count;
  expect(Math.abs(mean - 0.5)).toBeLessThan(0.001);
  expect(Math.abs(sumSq / count - mean * mean - 1 / 12)).toBeLessThan(0.001);
  expect(Math.abs((12 * covVoice) / count)).toBeLessThan(0.005);
  expect(Math.abs((12 * covLayer) / count)).toBeLessThan(0.005);
});

test("normal and exponential helpers have expected moments", () => {
  const rng = new Rng(250);
  const count = 100000;
  let normal = 0;
  let squared = 0;
  let exponential = 0;
  for (let i = 0; i < count; i++) {
    const x = rng.normal();
    normal += x;
    squared += x * x;
    exponential += rng.exponential(2);
  }
  expect(Math.abs(normal / count)).toBeLessThan(0.015);
  expect(Math.abs(squared / count - 1)).toBeLessThan(0.025);
  expect(Math.abs(exponential / count - 2)).toBeLessThan(0.025);
});

test("biquad responses match the analytic bilinear-transform response", () => {
  const rate = 48000;
  const fc = 2100;
  const q = 0.9;
  for (const type of [
    "lowpass",
    "highpass",
    "bandpass",
    "lowshelf",
    "highshelf",
    "peaking",
  ] as const) {
    const filter = new Biquad();
    const A = 10 ** (6 / 40);
    filter.configure(type, rate, fc, q, 6);
    for (const frequency of [120, 650, fc, 6000, 16000]) {
      const w =
        Math.tan((Math.PI * frequency) / rate) /
        Math.tan((Math.PI * fc) / rate);
      const w2 = w * w;
      const w4 = w2 * w2;
      const d = (1 - w2) ** 2 + w2 / (q * q);
      const expectedPower = {
        lowpass: 1 / d,
        highpass: w4 / d,
        bandpass: w2 / (q * q * d),
        lowshelf: (A * A + w4) / (1 / (A * A) + w4),
        highshelf: (1 + A * A * w4) / (1 + w4 / (A * A)),
        peaking:
          ((1 - w2) ** 2 + w2 * (A / q) ** 2) /
          ((1 - w2) ** 2 + w2 / (A * q) ** 2),
      }[type];
      expect(
        Math.abs(
          20 * Math.log10(filter.magnitude(rate, frequency)) -
            10 * Math.log10(expectedPower),
        ),
      ).toBeLessThan(0.1);
    }
  }
});

function noiseSlope(samples: Float32Array, low: number, high: number): number {
  const size = 16384;
  const binHz = 48000 / size;
  const power = spectrum(samples, size);
  const values: number[] = [];
  for (let hz = low; hz < high; hz *= 2) {
    let sum = 0;
    const first = Math.ceil(hz / binHz);
    const end = Math.ceil(Math.min(2 * hz, high) / binHz);
    for (let k = first; k < end; k++) sum += power[k];
    values.push(10 * Math.log10(sum / (end - first)));
  }
  const center = (values.length - 1) / 2;
  let numerator = 0;
  let divisor = 0;
  for (let i = 0; i < values.length; i++) {
    numerator += (i - center) * values[i];
    divisor += (i - center) ** 2;
  }
  return numerator / divisor;
}

test("pink and brown noise have the expected averaged octave slopes", () => {
  const rng = new Rng(817);
  const pink = new Pink();
  const brown = new Brown();
  const p = new Float32Array(2 ** 19);
  const b = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) {
    const w = white(rng);
    p[i] = pink.next(w);
    b[i] = brown.next(w);
  }
  expect(Math.abs(noiseSlope(p, 100, 10000) + 3)).toBeLessThan(0.7);
  // Above the leaky integrator's 154 Hz corner, its slope approaches -6 dB/oct.
  expect(Math.abs(noiseSlope(b, 400, 10000) + 6)).toBeLessThan(0.7);
});

test("shot-noise arrivals track the intensity-dependent grain density", () => {
  const rate = 192000;
  const counts = [0.1, 0.9].map((intensity) => {
    const shots = new ShotNoise(new Rng(42), rate);
    const expected = patterRate(intensity);
    const tau = 0.008 - 0.007 * intensity;
    shots.configure(expected, tau, 1);
    const decay = exp2(-1 / (LN2 * tau * rate));
    let arrivals = 0;
    let last = 0;
    for (let i = 0; i < rate * 4; i++) {
      const value = shots.next();
      if (value > last * decay) arrivals++;
      last = value;
    }
    expect(Math.abs(arrivals - 4 * expected)).toBeLessThan(
      4 * Math.sqrt(4 * expected),
    );
    return arrivals;
  });
  expect(counts[1]).toBeGreaterThan(4 * counts[0]);
});

test("WAV encodes interleaved little-endian 16-bit stereo PCM", () => {
  const wav = writeWav(
    Float32Array.of(1, -0.5),
    Float32Array.of(-1, 0.5),
    48000,
  );
  const view = new DataView(wav.buffer);
  expect(view.getUint32(0)).toBe(0x52494646);
  expect(view.getUint32(4, true)).toBe(wav.length - 8);
  expect(view.getUint32(8)).toBe(0x57415645);
  expect(view.getUint16(22, true)).toBe(2);
  expect(view.getUint32(24, true)).toBe(48000);
  expect(view.getUint16(34, true)).toBe(16);
  expect(view.getUint32(40, true)).toBe(8);
  expect([44, 46, 48, 50].map((offset) => view.getInt16(offset, true))).toEqual(
    [32767, -32768, -16384, 16384],
  );
});
