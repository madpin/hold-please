// Far-rain texture metrics: band envelope modulation, slow drift, stereo coherence and onsets.
import { Biquad } from "../packages/engine/src/dsp/biquad";
import { Engine } from "../packages/engine/src/index";
import { clampScene, createDefaultScene } from "../packages/scene/src/index";
import { fft } from "./texture-analysis";

export const RATE = 48000;
export const OCTAVES = [250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const sliderFor = (meters: number) =>
  Math.log(meters / 2) / Math.log(400);

export function renderDistance(
  meters: number,
  intensity: number,
  seconds: number,
  options: { seed?: number; quality?: 0 | 1 | 2; width?: number } = {},
) {
  const { seed = 1, quality = 2, width } = options;
  const scene = createDefaultScene(seed);
  scene.rain.intensity = intensity;
  scene.rain.distance = Math.min(1, sliderFor(meters));
  if (width !== undefined) scene.rain.width = width;
  const engine = new Engine({ sampleRate: RATE, seed, quality });
  engine.setScene(clampScene(scene), 0);
  const frames = Math.round(seconds * RATE);
  const left = new Float32Array(frames),
    right = new Float32Array(frames);
  engine.render(left, right, frames);
  return { left, right };
}

export function bandpass(x: ArrayLike<number>, lo: number, hi: number) {
  const low = [new Biquad(), new Biquad()],
    high = [new Biquad(), new Biquad()];
  for (const f of low) f.configure("lowpass", RATE, hi);
  for (const f of high) f.configure("highpass", RATE, lo);
  const out = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let v = x[i];
    for (const f of high) v = f.next(v);
    for (const f of low) v = f.next(v);
    out[i] = v;
  }
  return out;
}

/** Band power averaged over 48-sample blocks: an envelope at 1 kHz. */
export function envelope(band: Float64Array) {
  const out = new Float64Array(Math.floor(band.length / 48));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let n = 0; n < 48; n++) sum += band[48 * i + n] ** 2;
    out[i] = sum / 48;
  }
  return out;
}

/** Welch power spectrum of the envelope relative to its mean; `variance` is the total. */
export function modulationSpectrum(env: Float64Array, size = 32768) {
  let mean = 0;
  for (const v of env) mean += v / env.length;
  const rel = Float64Array.from(env, (v) => v / mean - 1);
  let variance = 0;
  for (const v of rel) variance += (v * v) / rel.length;
  const power = new Float64Array(size / 2 + 1);
  const real = new Float64Array(size),
    imag = new Float64Array(size);
  const window = Float64Array.from(
    real,
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  );
  for (let start = 0; start + size <= rel.length; start += size / 2) {
    for (let i = 0; i < size; i++) real[i] = rel[start + i] * window[i];
    imag.fill(0);
    fft(real, imag);
    for (let k = 0; k < power.length; k++)
      power[k] += real[k] ** 2 + imag[k] ** 2;
  }
  return { power, variance, binHz: 1000 / size };
}

/** RMS modulation index (fraction of the mean power) between two modulation frequencies. */
export function modulationIndex(
  spectrum: ReturnType<typeof modulationSpectrum>,
  from: number,
  to: number,
) {
  const { power, variance, binHz } = spectrum;
  let band = 0,
    total = 0;
  for (let k = 1; k < power.length; k++) {
    total += power[k];
    const hz = k * binHz;
    if (hz >= from && hz < to) band += power[k];
  }
  return Math.sqrt((variance * band) / total);
}

export function kurtosis(x: ArrayLike<number>) {
  let mean = 0;
  for (let i = 0; i < x.length; i++) mean += x[i] / x.length;
  let m2 = 0,
    m4 = 0;
  for (let i = 0; i < x.length; i++) {
    const d = x[i] - mean;
    m2 += d * d;
    m4 += d ** 4;
  }
  return (x.length * m4) / (m2 * m2);
}

/** Upward crossings of 2.5x the local (200 ms) mean power by the 1 ms power, per second. */
export function onsetRate(band: Float64Array) {
  const block = RATE / 1000;
  const power = new Float64Array(Math.floor(band.length / block));
  for (let i = 0; i < power.length; i++) {
    let sum = 0;
    for (let n = 0; n < block; n++) sum += band[block * i + n] ** 2;
    power[i] = sum / block;
  }
  let local = power[0],
    count = 0,
    above = false;
  for (const p of power) {
    local += (p - local) / 200;
    const now = p > 2.5 * local;
    if (now && !above) count++;
    above = now;
  }
  return count / (power.length / 1000);
}

export interface BandStats {
  band: string;
  levelDb: number;
  slow: number;
  patter: number;
  rough: number;
  kurtosis: number;
  onsets: number;
}

export const ENVELOPE_BANDS = [
  [300, 1000],
  [1000, 3000],
  [3000, 8000],
] as const;

export function bandStats(x: ArrayLike<number>, lo: number, hi: number) {
  const band = bandpass(x, lo, hi);
  const spectrum = modulationSpectrum(envelope(band), 16384);
  let energy = 0;
  for (const v of band) energy += (v * v) / band.length;
  return {
    band: `${lo}-${hi}`,
    levelDb: 10 * Math.log10(energy + 1e-30),
    slow: modulationIndex(spectrum, 0.05, 2),
    patter: modulationIndex(spectrum, 2, 20),
    rough: modulationIndex(spectrum, 20, 200),
    kurtosis: kurtosis(band),
    onsets: onsetRate(band),
  } satisfies BandStats;
}

/** Windowed FFT frames: `visit` gets the spectrum's real and imaginary parts. */
export function stft(
  x: ArrayLike<number>,
  size: number,
  hop: number,
  visit: (real: Float64Array, imag: Float64Array, frame: number) => void,
  from = 0,
) {
  const real = new Float64Array(size),
    imag = new Float64Array(size);
  const window = Float64Array.from(
    real,
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  );
  let frame = 0;
  for (let start = from; start + size <= x.length; start += hop) {
    for (let i = 0; i < size; i++) real[i] = x[start + i] * window[i];
    imag.fill(0);
    fft(real, imag);
    visit(real, imag, frame++);
  }
}

/** Per octave band: zero-lag correlation of L and R and mean magnitude-squared coherence. */
export function stereoBands(
  left: ArrayLike<number>,
  right: ArrayLike<number>,
  size = 4096,
) {
  const bins = size / 2 + 1;
  const xx = new Float64Array(bins),
    yy = new Float64Array(bins),
    re = new Float64Array(bins),
    im = new Float64Array(bins);
  const rr = new Float64Array(size),
    ri = new Float64Array(size);
  const window = Float64Array.from(
    rr,
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  );
  const lr = new Float64Array(size),
    li = new Float64Array(size);
  for (let start = 0; start + size <= left.length; start += size / 2) {
    for (let i = 0; i < size; i++) {
      lr[i] = left[start + i] * window[i];
      rr[i] = right[start + i] * window[i];
    }
    li.fill(0);
    ri.fill(0);
    fft(lr, li);
    fft(rr, ri);
    for (let k = 0; k < bins; k++) {
      xx[k] += lr[k] ** 2 + li[k] ** 2;
      yy[k] += rr[k] ** 2 + ri[k] ** 2;
      re[k] += lr[k] * rr[k] + li[k] * ri[k];
      im[k] += li[k] * rr[k] - lr[k] * ri[k];
    }
  }
  return OCTAVES.map((center) => {
    const lo = Math.round((center / Math.SQRT2 / RATE) * size),
      hi = Math.round(((center * Math.SQRT2) / RATE) * size);
    let sxx = 0,
      syy = 0,
      sre = 0,
      msc = 0;
    for (let k = lo; k < hi; k++) {
      sxx += xx[k];
      syy += yy[k];
      sre += re[k];
      msc += (re[k] ** 2 + im[k] ** 2) / (xx[k] * yy[k]);
    }
    return {
      center,
      correlation: sre / Math.sqrt(sxx * syy),
      coherence: msc / (hi - lo),
    };
  });
}

/** Octave band levels (dB, power per bin summed) of the mono mix. */
export function octaveLevels(x: ArrayLike<number>, size = 8192) {
  const power = new Float64Array(size / 2 + 1);
  stft(x, size, size / 2, (r, i) => {
    for (let k = 0; k < power.length; k++) power[k] += r[k] ** 2 + i[k] ** 2;
  });
  let frames = 0;
  stft(x, size, size / 2, () => frames++);
  return OCTAVES.map((center) => {
    const lo = Math.round((center / Math.SQRT2 / RATE) * size),
      hi = Math.round(((center * Math.SQRT2) / RATE) * size);
    let sum = 0;
    for (let k = lo; k < hi; k++) sum += power[k];
    return 10 * Math.log10(sum / frames / size ** 2 + 1e-30);
  });
}

/** Mean over third-octave bands of the standard deviation (dB) of 0.34 s band power. */
export function spectralDrift(x: ArrayLike<number>, maxHz = 8000) {
  const size = 16384;
  const bands: [number, number][] = [];
  for (let f = 200; f * 2 ** (1 / 3) < maxHz; f *= 2 ** (1 / 3))
    bands.push([
      Math.round((f / RATE) * size),
      Math.round(((f * 2 ** (1 / 3)) / RATE) * size),
    ]);
  const series: number[][] = bands.map(() => []);
  stft(x, size, size / 2, (r, i) => {
    for (const [n, [lo, hi]] of bands.entries()) {
      let sum = 0;
      for (let k = lo; k < hi; k++) sum += r[k] ** 2 + i[k] ** 2;
      series[n].push(10 * Math.log10(sum + 1e-30));
    }
  });
  let total = 0;
  for (const s of series) {
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    total += Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length);
  }
  return total / series.length;
}

/** Highest prominence over the 187.5 Hz grid (the block rate and its half). */
export function blockGridLines(x: Float32Array, size = 16384) {
  const binHz = RATE / size;
  const power = new Float64Array(size / 2 + 1);
  stft(x, size, size / 2, (r, i) => {
    for (let k = 0; k < power.length; k++) power[k] += r[k] ** 2 + i[k] ** 2;
  });
  const db = power.map((p) => 10 * Math.log10(p + 1e-30));
  const half = Math.round(220 / binHz / 2);
  let worst = Number.NEGATIVE_INFINITY;
  for (let f = 187.5; f < 10000; f += 187.5) {
    const k = Math.round(f / binHz);
    const around = Array.from(db.subarray(k - half, k + half + 1)).sort(
      (a, b) => a - b,
    );
    const floor = around[around.length >> 1];
    let peak = Number.NEGATIVE_INFINITY;
    for (let j = k - 2; j <= k + 2; j++) peak = Math.max(peak, db[j]);
    worst = Math.max(worst, peak - floor);
  }
  return worst;
}

export function mono(left: Float32Array, right: Float32Array) {
  return Float32Array.from(left, (l, i) => 0.5 * (l + right[i]));
}

export function summarize(left: Float32Array, right: Float32Array) {
  const m = mono(left, right);
  const skip = 2 * RATE;
  const body = m.subarray(skip);
  let energy = 0,
    peak = 0;
  for (let i = skip; i < left.length; i++) {
    energy += left[i] ** 2 + right[i] ** 2;
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const octaves = octaveLevels(body);
  let weighted = 0,
    sum = 0;
  octaves.forEach((db, n) => {
    const p = 10 ** (db / 10);
    weighted += p * OCTAVES[n];
    sum += p;
  });
  return {
    rmsDb: 10 * Math.log10(energy / (2 * (left.length - skip))),
    peakDb: 20 * Math.log10(peak),
    octaveDb: octaves.map((v) => Math.round(v * 100) / 100),
    octaveCentroid: weighted / sum,
    bands: ENVELOPE_BANDS.map(([lo, hi]) => bandStats(body, lo, hi)),
    drift: spectralDrift(body),
    stereo: stereoBands(left.subarray(skip), right.subarray(skip)),
    blockLine: blockGridLines(body),
  };
}
