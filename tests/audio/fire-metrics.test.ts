import { expect, test } from "bun:test";
import {
  amplitudeSlope,
  audibleWoodOnsets,
  bandEnergyDb,
  crackleMuteComparison,
  crestFactorDb,
  detectEvents,
  distanceCheck,
  doorCheck,
  envelopeAutocorr,
  eventRate,
  fanoFactor,
  formatTable,
  lappingDepth,
  lifecycleTrend,
  mp3Check,
  readWav,
  runArchetypeChecks,
  sanity,
  shortTimeCentroid,
  spearman,
  spectrumTilt,
  welchPsd,
  windowCrossCorr,
} from "../../tools/fire-metrics";

const sr = 24_000;

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

function noise(seconds: number, seed = 41, rate = sr) {
  const rand = random(seed);
  return Float64Array.from({ length: seconds * rate }, () => 2 * rand() - 1);
}

function lowpass(x: Float64Array, cutoff: number, stages = 1) {
  const pole = Math.exp((-2 * Math.PI * cutoff) / sr);
  let y = x;
  for (let k = 0; k < stages; k++) {
    let last = 0;
    y = y.map((sample) => {
      last = (1 - pole) * sample + pole * last;
      return last;
    });
  }
  return y;
}

function sine(seconds: number, hz: number) {
  return Float64Array.from({ length: seconds * sr }, (_, i) =>
    Math.sin((2 * Math.PI * hz * i) / sr),
  );
}

test("Welch recovers white, pink and brown spectral slopes", () => {
  const rate = 48_000;
  const white = noise(10, 41, rate);
  // A truncated fractional integrator has a 1/f power response.
  const taps = new Float64Array(256);
  taps[0] = 1;
  for (let i = 1; i < taps.length; i++) taps[i] = taps[i - 1] * (1 - 0.5 / i);
  const pink = white.map((_, i) => {
    let sum = 0;
    for (let j = 0; j < Math.min(i + 1, taps.length); j++)
      sum += taps[j] * white[i - j];
    return sum;
  });
  let integrated = 0;
  const brown = white.map((sample) => {
    integrated = 0.999 * integrated + sample;
    return integrated;
  });
  const band = { lo: 100, hi: 10_000 };
  expect(Math.abs(spectrumTilt(white, rate, band))).toBeLessThan(0.7);
  expect(Math.abs(spectrumTilt(pink, rate, band) + 3)).toBeLessThan(0.7);
  expect(Math.abs(spectrumTilt(brown, rate, band) + 6)).toBeLessThan(1);
});

test("one-sided Welch density integrates to the sine's mean square", () => {
  const x = sine(3, 1000);
  const { binHz, psd } = welchPsd(x, sr, { segment: 6000, overlap: 0.75 });
  expect(psd.reduce((sum, value) => sum + value, 0) * binHz).toBeCloseTo(
    0.5,
    6,
  );
  expect(bandEnergyDb(x, sr, 900, 1100)).toBeCloseTo(-3.01, 2);
  expect(bandEnergyDb(x, sr, 2000, 4000)).toBeLessThan(-60);
});

function clicks(times: number[], duration: number) {
  const x = noise(duration, 77).map((sample) => sample * 0.0005);
  for (const time of times) x[Math.round(time * sr)] += 0.8;
  return x;
}

test("regular clicks recover the scheduled rate and have low Fano factor and high crest", () => {
  const duration = 10;
  const times = Array.from({ length: 100 }, (_, i) => i / 10 + 0.05);
  const x = clicks(times, duration);
  const found = detectEvents(x, sr).times;
  expect(Math.abs(eventRate(found, duration) / 10 - 1)).toBeLessThan(0.02);
  expect(fanoFactor(found, { duration })).toBeLessThan(0.3);
  expect(crestFactorDb(x, sr, { windowSec: 1 }).median).toBeGreaterThan(20);
});

test("fanoFactor bins quotients within rounding error of an integer (0.3 / 0.1) into the exact window", () => {
  expect(0.3 / 0.1).toBeLessThan(3); // the floating-point trap this guards against
  // One event exactly on every 0.1 s boundary: one per window, so zero variance.
  const boundaries = Array.from({ length: 10 }, (_, i) => i * 0.1);
  expect(fanoFactor(boundaries, { duration: 1, windowSec: 0.1 })).toBe(0);
  // duration / windowSec = 0.3 / 0.1 must give three windows, so the third event is counted.
  // counts [1, 1, 2]: mean 4/3, variance 2/9, Fano 1/6.
  expect(
    fanoFactor([0.05, 0.15, 0.25, 0.25], { duration: 0.3, windowSec: 0.1 }),
  ).toBeCloseTo(1 / 6, 10);
  // 0.3 belongs to window 3, not 2: counts [1, 0, 0, 3], mean 1, Fano 6 / 4.
  expect(
    fanoFactor([0.3, 0.3, 0.3, 0.05], { duration: 0.4, windowSec: 0.1 }),
  ).toBeCloseTo(1.5, 10);
});

test("detected Poisson and clustered trains have distinct Fano factors", () => {
  const duration = 20;
  const rand = random(32);
  const times: number[] = [];
  for (
    let time = -Math.log(1 - rand()) / 4;
    time < duration;
    time += -Math.log(1 - rand()) / 4
  )
    times.push(time);
  const poisson = detectEvents(clicks(times, duration), sr).times;
  expect(
    Math.abs(eventRate(poisson, duration) / eventRate(times, duration) - 1),
  ).toBeLessThan(0.1);
  expect(Math.abs(eventRate(poisson, duration) / 4 - 1)).toBeLessThan(0.1);
  expect(Math.abs(fanoFactor(poisson, { duration }) - 1)).toBeLessThan(0.3);

  const clustered = Array.from({ length: 16 }, (_, i) => [
    i + 0.02,
    i + 0.04,
    i + 0.06,
    i + 0.08,
  ]).flat();
  const detected = detectEvents(clicks(clustered, duration), sr).times;
  expect(eventRate(detected, duration)).toBeCloseTo(
    clustered.length / duration,
    1,
  );
  expect(fanoFactor(detected, { duration })).toBeGreaterThan(1.2);
});

test("amplitude PDF recovers a truncated power-law exponent and flags narrow ranges", () => {
  const rand = random(331);
  const peaks = Float64Array.from(
    { length: 20_000 },
    () => 0.002 / (1 - 0.99 * rand()),
  );
  const result = amplitudeSlope(peaks);
  expect(result.insufficient).toBe(false);
  expect(result.decades).toBeGreaterThanOrEqual(1.5);
  expect(Math.abs(result.slope + 2)).toBeLessThan(0.5);
  expect(result.topTruncation).toBe(true);
  expect(amplitudeSlope([0.2, 0.3, 0.5]).insufficient).toBe(true);
});

test("centroid rises through a sweep of brighter filters", () => {
  const cutoffs = [120, 200, 320, 500, 800, 1400, 2300, 3800];
  const sweep = new Float64Array(cutoffs.length * sr);
  for (const [i, cutoff] of cutoffs.entries())
    sweep.set(lowpass(noise(1, 23), cutoff, 2), i * sr);
  expect(
    spearman(cutoffs, shortTimeCentroid(sweep, sr, { winSec: 1 })),
  ).toBeGreaterThanOrEqual(0.8);
});

test("Spearman handles inverse ranks, ties and undefined correlation", () => {
  expect(spearman([1, 3, 2], [4, 9, 7])).toBe(1);
  expect(spearman([1, 2, 3], [3, 2, 1])).toBe(-1);
  expect(spearman([1, 1, 3], [1, 2, 3])).toBeCloseTo(Math.sqrt(3) / 2);
  expect(spearman([1, 1], [1, 2])).toBeNaN();
});

test("sine crest is 3.01 dB at both window sizes", () => {
  const x = sine(10, 1000);
  for (const windowSec of [1, 5]) {
    const { values, median } = crestFactorDb(x, sr, { windowSec });
    expect(values).toHaveLength(10 / windowSec);
    expect(Math.abs(median - 3.01)).toBeLessThan(0.1);
  }
});

test("envelopeAutocorr on a clip too short for any lag is ungraded, not a passing zero", () => {
  const short = noise(1, 9);
  const result = envelopeAutocorr(short, sr);
  expect(result.lagsEvaluated).toBe(0);
  expect(Number.isNaN(result.peak)).toBe(true);
  expect(Number.isNaN(result.lag)).toBe(true);
  const row = runArchetypeChecks(short, sr, "gas").find(
    ({ check }) => check === "Envelope autocorrelation",
  );
  expect(row?.pass).toBe(null);
  expect(row?.expected).not.toBe(null);
  const table = formatTable(
    runArchetypeChecks(short, sr, "gas").filter(
      ({ check }) => check === "Envelope autocorrelation",
    ),
  );
  expect(table).toContain("n/a");
  expect(table).not.toContain("PASS");
});

test("repetition metrics distinguish a two-second loop from fresh noise", () => {
  const seed = noise(2);
  const loop = Float64Array.from(
    { length: 12 * sr },
    (_, i) => seed[i % seed.length],
  );
  const fresh = noise(12, 72);
  const repeated = envelopeAutocorr(loop, sr, {
    band: [1, 50],
    lagRange: [0.1, 60],
  });
  expect(repeated.peak).toBeGreaterThan(0.3);
  expect(repeated.lag / 2).toBeCloseTo(Math.round(repeated.lag / 2), 2);
  expect(envelopeAutocorr(fresh, sr).peak).toBeLessThan(0.3);
  expect(envelopeAutocorr(fresh, sr).lagsEvaluated).toBeGreaterThan(100);
  expect(windowCrossCorr(loop, sr)).toBeGreaterThan(0.3);
  expect(windowCrossCorr(fresh, sr)).toBeLessThan(0.2);
});

test("a crackle mute separates bed peaks from the crackle contribution", () => {
  const bed = new Float64Array(2 * sr);
  bed[sr / 2] = 1;
  const mixed = bed.slice();
  mixed[sr] = 0.1;
  expect(detectEvents(mixed, sr).times).toHaveLength(2);
  expect(crackleMuteComparison(mixed, bed, sr)).toEqual({
    muted: 1,
    difference: 1,
  });
});

test("counts only scheduled onsets above the local masking level and separates coincident foley", () => {
  const bed = noise(2).map((value) => value * 0.01);
  const frames = [sr / 2, sr, (3 * sr) / 2];
  bed[frames[0]] += 1;
  bed[sr - Math.round(0.006 * sr)] += 0.8;
  const mixed = bed.slice();
  mixed[frames[1]] += 0.4;
  mixed[frames[2]] += 0.0001;
  const paired = audibleWoodOnsets(mixed, bed, sr, frames);
  expect(paired.audible).toBe(1);
  expect(paired.events.times).toHaveLength(1);
  expect(paired.events.times[0]).toBeCloseTo(1, 3);
  const muted = audibleWoodOnsets(bed, bed, sr, frames);
  expect(muted.audible).toBe(0);
  expect(muted.events.times).toHaveLength(0);
});

test("sanity detects DC, NaN, infinity and a second of digital silence", () => {
  const clean = noise(4).map((value) => value * 0.1);
  expect(sanity(clean, sr).pass).toBe(true);
  const damaged = clean.map((value) => value + 0.01);
  damaged.fill(0, sr, 2 * sr);
  damaged[0] = NaN;
  damaged[1] = Infinity;
  const result = sanity({ left: clean, right: damaged }, sr);
  expect(result.pass).toBe(false);
  expect(result.dc).toBeGreaterThan(1e-3);
  expect(result.nonFinite).toBe(2);
  expect(result.longestSilenceSec).toBe(1);
});

test("door check measures treble loss and a body resonance", () => {
  const open = noise(6);
  const body = sine(6, 430);
  const closed = lowpass(open, 700, 2).map(
    (sample, i) => sample + 0.15 * body[i],
  );
  const result = doorCheck(closed, open, sr);
  expect(result.highDeltaDb).toBeLessThan(-6);
  expect(result.bodyResonancesHz.some((hz) => Math.abs(hz - 430) < 5)).toBe(
    true,
  );
  expect(result.pass).toBe(true);
  expect(doorCheck(lowpass(open, 700, 2), open, sr).pass).toBe(false);
});

test("distance check measures the attenuated copy with fewer audible events", () => {
  const near = noise(8).map((sample) => sample * 0.04);
  const times = Array.from({ length: 16 }, (_, i) => 0.25 + 0.5 * i);
  for (const time of times) {
    const start = Math.round(time * sr);
    for (let i = 0; i < 120; i++) {
      const taper = Math.sin((Math.PI * i) / 120) ** 2;
      near[start + i] += 0.9 * taper * Math.sin((2 * Math.PI * 6000 * i) / sr);
    }
  }
  const filtered = lowpass(near, 900, 4);
  const energy = (x: Float64Array) =>
    x.reduce((sum, sample) => sum + sample ** 2, 0);
  const gain = 10 ** (-18 / 20) * Math.sqrt(energy(near) / energy(filtered));
  const result = distanceCheck(
    near,
    filtered.map((sample) => sample * gain),
    sr,
  );
  expect(result.energyDeltaDb).toBeCloseTo(-18, 5);
  expect(result.centroidDown).toBe(true);
  expect(result.eventRateDown).toBe(true);
  expect(result.pass).toBe(true);
});

test("lapping detects 2 Hz amplitude modulation and rejects a steady carrier", () => {
  const steady = sine(10, 80);
  const modulated = steady.map(
    (value, i) => value * (1 + 0.35 * Math.sin((2 * Math.PI * 2 * i) / sr)),
  );
  expect(lappingDepth(modulated, sr)).toBeGreaterThan(3);
  expect(lappingDepth(steady, sr)).toBeLessThan(1);
});

test("lifecycle and MP3 comparison expose differences and pass unchanged round trips", async () => {
  const bright = noise(10, 413).map((value) => value * 0.001);
  for (let i = 0; i < 10; i++) bright[Math.round((i + 0.5) * sr)] += 0.9;
  const dark = lowpass(noise(10, 137), 260, 3);
  const x = new Float64Array(20 * sr);
  x.set(bright);
  x.set(dark, bright.length);
  expect(lifecycleTrend(x, sr).pass).toBe(true);
  expect(lifecycleTrend(x.slice().reverse(), sr).pass).toBe(false);
  expect((await mp3Check(x, sr, async (pcm) => pcm.slice())).pass).toBe(true);
  expect((await mp3Check(x, sr, () => dark)).pass).toBe(false);
});

test("mp3Check measures the original PCM, so an encoder that mutates its input changes nothing", async () => {
  const x = noise(10, 51).map((sample) => sample * 0.05);
  for (let i = 0; i < 10; i++) x[Math.round((i + 0.5) * sr)] += 0.9;
  const original = x.slice();
  const honest = await mp3Check(x, sr, (pcm) => pcm.slice());
  const mutating = await mp3Check(x, sr, (pcm) => {
    const decoded = pcm.slice();
    pcm.fill(0); // a hostile encoder wipes its input
    return decoded;
  });
  expect(mutating).toEqual(honest);
  expect(honest.pass).toBe(true);
  expect(x).toEqual(original);
});

function wav(bits: number, channels: number, floating: boolean) {
  const stride = bits / 8;
  const size = stride * channels;
  const bytes = new Uint8Array(54 + size + (size % 2));
  const view = new DataView(bytes.buffer);
  bytes.set(Buffer.from("RIFF"), 0);
  view.setUint32(4, bytes.length - 8, true);
  bytes.set(Buffer.from("WAVEJUNK"), 8);
  view.setUint32(16, 1, true);
  bytes.set(Buffer.from("fmt "), 22);
  view.setUint32(26, 16, true);
  view.setUint16(30, floating ? 3 : 1, true);
  view.setUint16(32, channels, true);
  view.setUint32(34, sr, true);
  view.setUint32(38, sr * size, true);
  view.setUint16(42, size, true);
  view.setUint16(44, bits, true);
  bytes.set(Buffer.from("data"), 46);
  view.setUint32(50, size, true);
  for (let i = 0; i < channels; i++) {
    const offset = 54 + i * stride;
    const value = i === 0 ? -0.5 : 0.25;
    if (floating) view.setFloat32(offset, value, true);
    else {
      const integer = value * 2 ** (bits - 1);
      for (let j = 0; j < stride; j++) bytes[offset + j] = integer >> (8 * j);
    }
  }
  return bytes;
}

test("WAV reader handles PCM widths, float, stereo and padded unknown chunks", () => {
  for (const [bits, channels, floating] of [
    [16, 1, false],
    [24, 1, false],
    [32, 2, false],
    [32, 2, true],
  ] as const) {
    const bytes = wav(bits, channels, floating);
    const decoded = readWav(bytes);
    expect(decoded.sampleRate).toBe(sr);
    expect(decoded.left[0]).toBe(-0.5);
    expect(decoded.right?.[0]).toBe(channels === 2 ? 0.25 : undefined);
    expect(decoded.pcm[0]).toBe(channels === 2 ? -0.125 : -0.5);
    expect(() => readWav(bytes.subarray(0, -1))).toThrow();
  }
});

test("archetype tables include relevant thresholds and descriptive rows", () => {
  const rows = runArchetypeChecks(sine(2, 1000), sr, "gas");
  expect(
    rows.find(({ check }) => check === "Median crest (1 s, dB)")?.pass,
  ).toBe(false);
  expect(
    rows.find(({ check }) => check === "Event rate (Hz)")?.pass,
  ).toBeNull();
  expect(formatTable(rows)).toContain("6 to 11");
});
