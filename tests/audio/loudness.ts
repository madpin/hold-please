// BS.1770 K-weighted short-term loudness for stereo renders.

function biquad(
  x: Float64Array,
  b0: number,
  b1: number,
  b2: number,
  a1: number,
  a2: number,
) {
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let n = 0; n < x.length; n++) {
    const y = b0 * x[n] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[n];
    y2 = y1;
    y1 = y;
    x[n] = y;
  }
}

function kWeight(input: Float32Array, rate: number): Float64Array {
  const x = Float64Array.from(input);
  // Stage 1: high shelf, +4 dB above about 1.7 kHz.
  let K = Math.tan((Math.PI * 1681.974450955533) / rate);
  const Vh = 10 ** (3.999843853973347 / 20);
  const Vb = Vh ** 0.4996667741545416;
  let Q = 0.7071752369554196;
  let a0 = 1 + K / Q + K * K;
  biquad(
    x,
    (Vh + (Vb * K) / Q + K * K) / a0,
    (2 * (K * K - Vh)) / a0,
    (Vh - (Vb * K) / Q + K * K) / a0,
    (2 * (K * K - 1)) / a0,
    (1 - K / Q + K * K) / a0,
  );
  // Stage 2: RLB high-pass at 38 Hz.
  K = Math.tan((Math.PI * 38.13547087602444) / rate);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  biquad(x, 1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  return x;
}

/** Loudness in LUFS of 400 ms windows every 100 ms. */
export function shortTermLoudness(
  left: Float32Array,
  right: Float32Array,
  rate: number,
  windowSec = 0.4,
  hopSec = 0.1,
): Float64Array {
  const l = kWeight(left, rate),
    r = kWeight(right, rate);
  const sums = new Float64Array(l.length + 1);
  for (let n = 0; n < l.length; n++)
    sums[n + 1] = sums[n] + l[n] * l[n] + r[n] * r[n];
  const w = Math.round(windowSec * rate),
    h = Math.round(hopSec * rate);
  const count = Math.max(0, Math.floor((l.length - w) / h));
  const out = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const energy = (sums[i * h + w] - sums[i * h]) / w;
    out[i] = -0.691 + 10 * Math.log10(energy + 1e-12);
  }
  return out;
}

export function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Float64Array.from(values).sort();
  const index = (sorted.length - 1) * p;
  const lo = Math.floor(index);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
}

/** Running means over `size` consecutive values (3 s from a 100 ms hop: 30). */
export function slidingMeans(values: ArrayLike<number>, size: number) {
  const out = new Float64Array(Math.max(0, values.length - size + 1));
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= size) sum -= values[i - size];
    if (i >= size - 1) out[i - size + 1] = sum / size;
  }
  return out;
}

/** Largest |change| between points at most `lag` steps apart. */
export function maxChangeWithin(values: ArrayLike<number>, lag: number) {
  let worst = 0;
  for (let i = 0; i < values.length; i++)
    for (let j = i + 1; j <= i + lag && j < values.length; j++)
      worst = Math.max(worst, Math.abs(values[j] - values[i]));
  return worst;
}

function spread(values: ArrayLike<number>) {
  let min = Infinity,
    max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    min = Math.min(min, values[i]);
    max = Math.max(max, values[i]);
  }
  return max - min;
}

/** p5-p95 of 400 ms loudness, spreads of 3 s and 10 s means, largest 10 s change of 3 s means. */
export function loudnessStats(loudness: ArrayLike<number>) {
  const means = slidingMeans(loudness, 30);
  return {
    range: percentile(loudness, 0.95) - percentile(loudness, 0.05),
    meanSpread: spread(means),
    slowSpread: spread(slidingMeans(loudness, 100)),
    change10s: maxChangeWithin(means, 100),
  };
}
