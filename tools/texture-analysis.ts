// Texture metrics: periodicity, spectral lines and block-rate peaks.

const BLOCK = 128;

// In-place radix-2 FFT with a cached twiddle table (the shared one recomputes cos/sin per butterfly).
const twiddles = new Map<number, Float64Array>();
function fft(real: Float64Array, imag: Float64Array): void {
  const size = real.length;
  let table = twiddles.get(size);
  if (!table) {
    table = new Float64Array(size);
    for (let k = 0; k < size / 2; k++) {
      table[2 * k] = Math.cos((-2 * Math.PI * k) / size);
      table[2 * k + 1] = Math.sin((-2 * Math.PI * k) / size);
    }
    twiddles.set(size, table);
  }
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const r = real[i];
      real[i] = real[j];
      real[j] = r;
      const q = imag[i];
      imag[i] = imag[j];
      imag[j] = q;
    }
  }
  for (let span = 2; span <= size; span *= 2) {
    const half = span / 2,
      stride = size / span;
    for (let start = 0; start < size; start += span) {
      for (let k = 0; k < half; k++) {
        const c = table[2 * k * stride],
          s = table[2 * k * stride + 1];
        const i = start + k,
          j = i + half;
        const r = real[j] * c - imag[j] * s;
        const q = real[j] * s + imag[j] * c;
        real[j] = real[i] - r;
        imag[j] = imag[i] - q;
        real[i] += r;
        imag[i] += q;
      }
    }
  }
}

// Fourth-order Butterworth highpass as two RBJ sections (Q 0.541, 1.307).
export function highpass(x: Float32Array, rate: number, hz: number) {
  const out = Float64Array.from(x);
  for (const q of [0.5411961, 1.306563]) {
    const w = (2 * Math.PI * hz) / rate;
    const alpha = Math.sin(w) / (2 * q),
      c = Math.cos(w);
    const a0 = 1 + alpha;
    const b0 = (1 + c) / 2 / a0,
      b1 = -(1 + c) / a0,
      a1 = (-2 * c) / a0,
      a2 = (1 - alpha) / a0;
    let x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0;
    for (let i = 0; i < out.length; i++) {
      const v = out[i];
      const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = v;
      y2 = y1;
      y1 = y;
      out[i] = y;
    }
  }
  return out;
}

// Largest |normalized autocorrelation| over [minLag, maxLag] samples, via FFT.
export function autocorrelationPeak(
  x: Float64Array,
  minLag: number,
  maxLag: number,
) {
  let size = 1;
  while (size < 2 * x.length) size *= 2;
  const real = new Float64Array(size),
    imag = new Float64Array(size);
  let mean = 0;
  for (const v of x) mean += v / x.length;
  for (let i = 0; i < x.length; i++) real[i] = x[i] - mean;
  fft(real, imag);
  for (let k = 0; k < size; k++) {
    real[k] = real[k] ** 2 + imag[k] ** 2;
    imag[k] = 0;
  }
  // The power spectrum is real and even, so a forward FFT gives the autocorrelation.
  fft(real, imag);
  let peak = 0,
    lag = 0;
  for (let k = minLag; k <= Math.min(maxLag, x.length - 1); k++) {
    const v = Math.abs(real[k] / real[0]);
    if (v > peak) {
      peak = v;
      lag = k;
    }
  }
  return { peak, lag };
}

// Welch power spectrum in dB: Hann window, 50 % overlap.
export function welchDb(x: Float64Array | Float32Array, size: number) {
  const power = new Float64Array(size / 2 + 1);
  const real = new Float64Array(size),
    imag = new Float64Array(size);
  const window = Float64Array.from(
    real,
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  );
  for (let start = 0; start + size <= x.length; start += size / 2) {
    for (let i = 0; i < size; i++) real[i] = x[start + i] * window[i];
    imag.fill(0);
    fft(real, imag);
    for (let k = 0; k < power.length; k++)
      power[k] += real[k] ** 2 + imag[k] ** 2;
  }
  return power.map((p) => 10 * Math.log10(p + 1e-30));
}

// Height of each bin in [from, to) above the running median of a window `widthHz` wide.
export function prominence(
  db: Float64Array,
  binHz: number,
  from = 0,
  to = db.length,
  widthHz = 440,
) {
  const half = Math.max(1, Math.round(widthHz / binHz / 2));
  const out = new Float64Array(db.length);
  const sorted: number[] = [];
  const search = (v: number) => {
    let lo = 0,
      hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  let left = Math.max(0, from - half),
    right = left;
  for (let k = from; k < to; k++) {
    const want = Math.min(db.length, k + half + 1);
    for (; right < want; right++)
      sorted.splice(search(db[right]), 0, db[right]);
    for (; left < k - half; left++) sorted.splice(search(db[left]), 1);
    out[k] = db[k] - sorted[sorted.length >> 1];
  }
  return out;
}

// 99th percentile of the line prominence between lo and hi Hz.
export function linePeak(
  x: Float32Array,
  rate: number,
  size = 32768,
  lo = 300,
  hi = 9000,
) {
  const binHz = rate / size;
  const from = Math.ceil(lo / binHz),
    to = Math.floor(hi / binHz);
  const prom = prominence(welchDb(x, size), binHz, from, to);
  const band = Array.from(prom.subarray(from, to)).sort((a, b) => a - b);
  return band[Math.floor(0.99 * (band.length - 1))];
}

// Largest prominence at the block rate's harmonics (rate / 128) below `hi` Hz.
// Above about 12 kHz the rain spectrum falls steeply and the median is unreliable.
export function blockRatePeak(
  x: Float32Array,
  rate: number,
  size = 16384,
  hi = 12000,
) {
  const binHz = rate / size;
  const prom = prominence(welchDb(x, size), binHz);
  let peak = Number.NEGATIVE_INFINITY;
  for (let f = rate / BLOCK; f < hi; f += rate / BLOCK) {
    const k = Math.round(f / binHz);
    for (let j = k - 2; j <= k + 2; j++) peak = Math.max(peak, prom[j]);
  }
  return peak;
}
