// Offline signal levels and windowed FFT power measurements.

export function levels(left: Float32Array, right: Float32Array) {
  let energy = 0;
  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    energy += left[i] ** 2 + right[i] ** 2;
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const rms = 10 * Math.log10(energy / (2 * left.length));
  const peakDb = 20 * Math.log10(peak);
  return { rms, peak: peakDb, crest: peakDb - rms };
}

function fft(real: Float64Array, imag: Float64Array): void {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    while ((j & bit) !== 0) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const temp = real[i];
      real[i] = real[j];
      real[j] = temp;
    }
  }
  for (let span = 2; span <= size; span *= 2) {
    for (let k = 0; k < span / 2; k++) {
      const angle = (-2 * Math.PI * k) / span;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      for (let i = k; i < size; i += span) {
        const j = i + span / 2;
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

export function spectrum(samples: Float32Array, size = 8192): Float64Array {
  const power = new Float64Array(size / 2 + 1);
  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  const window = Float64Array.from(
    real,
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size),
  );
  for (let start = 0; start < samples.length; start += size) {
    for (let i = 0; i < size; i++)
      real[i] = (samples[start + i] ?? 0) * window[i];
    imag.fill(0);
    fft(real, imag);
    for (let k = 0; k < power.length; k++)
      power[k] += real[k] ** 2 + imag[k] ** 2;
  }
  return power;
}

export function centroid(
  left: Float32Array,
  right: Float32Array,
  rate: number,
): number {
  const a = spectrum(left);
  const b = spectrum(right);
  let sum = 0;
  let weighted = 0;
  for (let k = 0; k < a.length; k++) {
    const power = a[k] + b[k];
    sum += power;
    weighted += k * power;
  }
  return (rate * weighted) / (2 * (a.length - 1) * sum);
}
