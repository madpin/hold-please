// Offline fireplace audio measurements and WAV reporting.
import {
  createMp3Encoder,
  SAMPLE_RATE,
  STREAM_MP3_KBPS,
} from "../apps/server/src/stream/mp3";
import { Engine } from "../packages/engine/src";
import type { FireEngineEvent } from "../packages/engine/src/fire/events";
import { FIRE_COMPONENTS } from "../packages/engine/src/fire/registry";
import { FireVoice } from "../packages/engine/src/fire/voice";
import {
  FIRE_PRESETS,
  type FireParams,
  type FirePresetId,
  fireDirector,
  fireSlice,
  woodFraction,
} from "../packages/scene/src";
import { percentile } from "../tests/audio/loudness";
import { spectrum } from "./audio-analysis";

type Pcm = Float32Array | Float64Array;
type Stereo = { left: Pcm; right: Pcm };
type Band = readonly [number, number];

export const ARCHETYPES = [
  "wood",
  "gas",
  "electric",
  "embers",
  "stove",
] as const;
type Archetype = (typeof ARCHETYPES)[number];

export const THRESHOLDS = {
  tilt: { lowBand: [30, 400], highBand: [400, 4000], wood: [-9, -5] },
  roar: { lowBand: [30, 200], highBand: [2000, 8000], contrastDb: [10, 25] },
  centroid: { winSec: 1, spearman: 0.8 },
  crest: {
    windowsSec: [1, 5],
    wood: [14, 26],
    gas: [6, 11],
    electric: [8, 14],
    embers: [12, 22],
  },
  events: {
    band: [1500, Infinity],
    thresholdDb: 12,
    medianWindowSec: 0.2,
    relativeError: 0.25,
    mergeSec: 0.01,
  },
  amplitude: {
    slope: [-2.5, -1.5],
    minDecades: 1.5,
    missingTailCount: 3,
    minBinCount: 5,
  },
  fano: { windowSec: 0.1, wood: 1.2, poisson: 1, electric: 0.8 },
  repetition: {
    band: [1, 50],
    lagRange: [0.1, 60],
    minOverlapSec: 5,
    peak: 0.3,
    windowSec: 5,
    cross: 0.2,
  },
  lapping: {
    carrierBand: [20, 200],
    modulationBand: [0.5, 6],
    depthDb: 3,
    minDurationSec: 2,
  },
  distance: { deltaDb: [-20, -16] },
  mp3: { bitrateKbps: 128, crestDb: 2, relativeCountError: 0.15 },
  lifecycle: { segmentSec: 10, relativeTolerance: 0.1, eventTolerance: 1 },
  door: {
    highHz: 2000,
    dropDb: 6,
    bodyBand: [80, 1200],
    prominenceDb: 6,
    prominenceRadiusHz: 20,
  },
  sanity: { dc: 1e-3, silenceSec: 0.5 },
} as const;

export function toMono(left: Pcm, right: Pcm): Float64Array {
  if (left.length !== right.length)
    throw new RangeError("Channel lengths differ");
  return Float64Array.from(left, (sample, i) => (sample + right[i]) / 2);
}

function fft(real: Float64Array, imag: Float64Array) {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const sample = real[i];
      real[i] = real[j];
      real[j] = sample;
    }
  }
  for (let span = 2; span <= size; span *= 2) {
    for (let k = 0; k < span / 2; k++) {
      const angle = (-2 * Math.PI * k) / span;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      for (let i = k; i < size; i += span) {
        const j = i + span / 2;
        const re = real[j] * cos - imag[j] * sin;
        const im = real[j] * sin + imag[j] * cos;
        real[j] = real[i] - re;
        imag[j] = imag[i] - im;
        real[i] += re;
        imag[i] += im;
      }
    }
  }
}

function windowSamples(seconds: number, sr: number) {
  const size = Math.round(seconds * sr);
  if (!Number.isSafeInteger(size) || size < 1)
    throw new RangeError("Invalid window duration or sample rate");
  return size;
}

function hann(i: number, size: number) {
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
}

export function welchPsd(
  x: Pcm,
  sr: number,
  { segment = 8192, overlap = 0.5 } = {},
) {
  if (
    !(sr > 0) ||
    !Number.isFinite(sr) ||
    !Number.isSafeInteger(segment) ||
    segment < 2 ||
    !(overlap >= 0 && overlap < 1)
  )
    throw new RangeError("Invalid Welch sample rate, segment size or overlap");
  const width = Math.min(segment, x.length);
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, width)));
  const binHz = sr / size;
  const psd = new Float64Array(size / 2 + 1);
  const frequencies = psd.map((_, k) => k * binHz);
  if (!width) return { frequencies, psd, binHz };
  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  const window = Float64Array.from({ length: width }, (_, i) =>
    width <= 2 ? 1 : hann(i, width),
  );
  const windowEnergy = window.reduce((sum, w) => sum + w * w, 0);
  const hop = Math.max(1, Math.round(width * (1 - overlap)));
  let count = 0;
  for (let start = 0; start + width <= x.length; start += hop) {
    for (let i = 0; i < width; i++) real[i] = x[start + i] * window[i];
    real.fill(0, width);
    imag.fill(0);
    fft(real, imag);
    for (let k = 0; k < psd.length; k++) psd[k] += real[k] ** 2 + imag[k] ** 2;
    count++;
  }
  for (let k = 0; k < psd.length; k++) {
    const sidedness = k === 0 || k === size / 2 ? 1 : 2;
    psd[k] *= sidedness / (count * sr * windowEnergy);
  }
  return { frequencies, psd, binHz };
}

function mean(x: ArrayLike<number>) {
  let sum = 0;
  for (let i = 0; i < x.length; i++) sum += x[i];
  return sum / x.length;
}

function covariance(a: ArrayLike<number>, b: ArrayLike<number>) {
  const aMean = mean(a);
  const bMean = mean(b);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - aMean) * (b[i] - bMean);
  return sum;
}

function tilt(
  { frequencies, psd }: ReturnType<typeof welchPsd>,
  lo: number,
  hi: number,
) {
  const logHz: number[] = [];
  const db: number[] = [];
  for (let k = 1; k < psd.length; k++) {
    if (frequencies[k] < lo || frequencies[k] > hi || !(psd[k] > 0)) continue;
    logHz.push(Math.log2(frequencies[k]));
    db.push(10 * Math.log10(psd[k]));
  }
  return covariance(logHz, db) / covariance(logHz, logHz);
}

export function spectrumTilt(
  x: Pcm,
  sr: number,
  { lo, hi }: { lo: number; hi: number },
) {
  return tilt(welchPsd(x, sr), lo, hi);
}

function bandEnergy(
  { frequencies, psd, binHz }: ReturnType<typeof welchPsd>,
  lo: number,
  hi: number,
) {
  let energy = 0;
  for (let k = 0; k < psd.length; k++) {
    if (frequencies[k] >= lo && frequencies[k] <= hi) energy += psd[k] * binHz;
  }
  return energy;
}

export function bandEnergyDb(x: Pcm, sr: number, lo: number, hi: number) {
  return 10 * Math.log10(bandEnergy(welchPsd(x, sr), lo, hi));
}

export function shortTimeCentroid(
  x: Pcm,
  sr: number,
  { winSec = THRESHOLDS.centroid.winSec }: { winSec?: number } = {},
) {
  const size = windowSamples(winSec, sr);
  const values: number[] = [];
  for (let offset = 0; offset < x.length; offset += size) {
    const frame = x.subarray(offset, offset + size);
    const fftSize =
      2 ** Math.floor(Math.log2(Math.max(2, Math.min(8192, frame.length))));
    const power = spectrum(
      frame instanceof Float32Array ? frame : Float32Array.from(frame),
      fftSize,
    );
    let sum = 0;
    let weighted = 0;
    for (let k = 0; k < power.length; k++) {
      sum += power[k];
      weighted += k * power[k];
    }
    values.push(sum ? (sr * weighted) / (fftSize * sum) : 0);
  }
  return values;
}

function ranks(values: ArrayLike<number>) {
  const indices = Array.from({ length: values.length }, (_, i) => i).sort(
    (a, b) => values[a] - values[b],
  );
  const result = new Float64Array(values.length);
  for (let start = 0; start < indices.length; ) {
    let end = start + 1;
    while (
      end < indices.length &&
      values[indices[start]] === values[indices[end]]
    )
      end++;
    for (let i = start; i < end; i++)
      result[indices[i]] = (start + end - 1) / 2;
    start = end;
  }
  return result;
}

export function spearman(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length)
    throw new RangeError("Rank sequences must have the same length");
  if (
    Array.from(a).some((value) => !Number.isFinite(value)) ||
    Array.from(b).some((value) => !Number.isFinite(value))
  )
    return NaN;
  const ra = ranks(a);
  const rb = ranks(b);
  return (
    covariance(ra, rb) / Math.sqrt(covariance(ra, ra) * covariance(rb, rb))
  );
}

export function crestFactorDb(
  x: Pcm,
  sr: number,
  { windowSec }: { windowSec: number },
) {
  const size = windowSamples(windowSec, sr);
  const values: number[] = [];
  for (let start = 0; start < x.length; start += size) {
    const end = Math.min(start + size, x.length);
    let peak = 0;
    let energy = 0;
    for (let i = start; i < end; i++) {
      peak = Math.max(peak, Math.abs(x[i]));
      energy += x[i] ** 2;
    }
    values.push(
      energy === 0
        ? NaN
        : 20 * Math.log10(peak / Math.sqrt(energy / (end - start))),
    );
  }
  return { values, median: percentile(values, 0.5) };
}

function filter(x: Pcm, sr: number, hz: number, high: boolean): Pcm {
  if ((!high && hz >= sr / 2) || (high && hz <= 0)) return x;
  const out = new Float64Array(x.length);
  if (hz <= 0 || hz >= sr / 2) return out;
  const angle = (2 * Math.PI * hz) / sr;
  const cos = Math.cos(angle);
  const alpha = Math.sin(angle) / Math.SQRT2;
  const b0 = (1 + (high ? cos : -cos)) / (2 * (1 + alpha));
  const b1 = (high ? -2 : 2) * b0;
  const a1 = (-2 * cos) / (1 + alpha);
  const a2 = (1 - alpha) / (1 + alpha);
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + z1;
    z1 = b1 * x[i] - a1 * y + z2;
    z2 = b0 * x[i] - a2 * y;
    out[i] = y;
  }
  return out;
}

export function bandPass(x: Pcm, sr: number, [lo, hi]: Band) {
  return filter(filter(x, sr, lo, true), sr, hi, false);
}

function peakEnvelope(carrier: Pcm, hop: number) {
  const envelope = new Float64Array(Math.ceil(carrier.length / hop));
  const offsets = new Int32Array(envelope.length);
  for (let i = 0; i < carrier.length; i++) {
    const block = Math.floor(i / hop);
    const peak = Math.abs(carrier[i]);
    if (peak > envelope[block]) {
      envelope[block] = peak;
      offsets[block] = i;
    }
  }

  return { envelope, offsets };
}

export function detectEvents(
  x: Pcm,
  sr: number,
  {
    band = THRESHOLDS.events.band,
    thresholdDb = THRESHOLDS.events.thresholdDb,
    medianWindowSec = THRESHOLDS.events.medianWindowSec,
  }: { band?: Band; thresholdDb?: number; medianWindowSec?: number } = {},
) {
  return carrierEvents(bandPass(x, sr, band), sr, thresholdDb, medianWindowSec);
}

function carrierEvents(
  carrier: Pcm,
  sr: number,
  thresholdDb: number,
  medianWindowSec: number,
  background?: Pcm,
) {
  const hop = Math.max(1, Math.round(sr / 500));
  const half = Math.floor(windowSamples(medianWindowSec, sr) / (2 * hop));
  const merge = windowSamples(THRESHOLDS.events.mergeSec, sr);
  const ratio = 10 ** (thresholdDb / 20);
  const { envelope, offsets } = peakEnvelope(carrier, hop);
  const times: number[] = [];
  const amplitudes: number[] = [];
  let previous = -Infinity;
  for (let i = 0; i < envelope.length; i++) {
    const peak = envelope[i];
    if (peak <= (envelope[i - 1] ?? 0) || peak < (envelope[i + 1] ?? 0))
      continue;
    const local = envelope.subarray(Math.max(0, i - half), i + half + 1);
    if (peak <= ratio * percentile(local, 0.5)) continue;
    const offset = offsets[i];
    if (
      background &&
      Math.abs(carrier[offset] - background[offset]) <=
        Math.abs(background[offset])
    )
      continue;
    if (offset - previous > merge) {
      times.push(offset / sr);
      amplitudes.push(peak);
    } else if (peak > amplitudes[amplitudes.length - 1]) {
      times[times.length - 1] = offset / sr;
      amplitudes[amplitudes.length - 1] = peak;
    }
    previous = offset;
  }
  return { times, amplitudes };
}

/** Counts peaks left by a crackle mute in an otherwise identical PCM render. */
export function crackleMuteComparison(full: Pcm, muted: Pcm, sr: number) {
  if (full.length !== muted.length) throw new Error("PCM lengths differ");
  const difference = Float64Array.from(full, (sample, i) => sample - muted[i]);
  return {
    muted: detectEvents(muted, sr).times.length,
    difference: detectEvents(difference, sr).times.length,
  };
}

// A paired residual retains the crackle contribution after distance and bus processing.
export function audibleWoodOnsets(
  full: Pcm,
  muted: Pcm,
  sr: number,
  frames: readonly number[],
) {
  if (full.length !== muted.length) throw new Error("PCM lengths differ");
  const carrier = bandPass(full, sr, THRESHOLDS.events.band);
  const background = bandPass(muted, sr, THRESHOLDS.events.band);
  const hop = Math.max(1, Math.round(sr / 500));
  const { envelope } = peakEnvelope(background, hop);
  const half = Math.floor((THRESHOLDS.events.medianWindowSec * sr) / (2 * hop));
  const ratio = 10 ** (THRESHOLDS.events.thresholdDb / 20);
  const window = windowSamples(THRESHOLDS.events.mergeSec, sr);
  let audible = 0;
  for (let i = 0; i < frames.length; i++) {
    const start = frames[i];
    const end = Math.min(
      start + window,
      frames[i + 1] ?? full.length,
      full.length,
    );
    let peak = 0;
    for (let at = start; at < end; at++)
      peak = Math.max(peak, Math.abs(carrier[at] - background[at]));
    const bin = Math.floor(start / hop);
    const local = envelope.subarray(Math.max(0, bin - half), bin + half + 1);
    if (peak > ratio * percentile(local, 0.5)) audible++;
  }
  const events = carrierEvents(
    carrier,
    sr,
    THRESHOLDS.events.thresholdDb,
    THRESHOLDS.events.medianWindowSec,
    background,
  );
  return { audible, events };
}

export function eventRate(times: ArrayLike<number>, duration: number) {
  return duration > 0 ? times.length / duration : NaN;
}

export function amplitudeSlope(peaks: ArrayLike<number>) {
  const sorted = Float64Array.from(peaks)
    .filter((value) => value > 0 && Number.isFinite(value))
    .sort();
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const decades = sorted.length ? Math.log10(max) - Math.log10(min) : 0;
  if (decades < THRESHOLDS.amplitude.minDecades)
    return { slope: NaN, decades, topTruncation: false, insufficient: true };

  // Log-spaced counts are divided by linear bin width to fit the PDF exponent.
  const binsPerDecade = 10;
  const start = Math.log10(min);
  const counts = new Uint32Array(Math.ceil(decades * binsPerDecade));
  for (const peak of sorted) {
    const bin = Math.floor((Math.log10(peak) - start) * binsPerDecade);
    counts[Math.min(bin, counts.length - 1)]++;
  }
  const logAmplitude: number[] = [];
  const logDensity: number[] = [];
  for (
    let i = 0;
    i < counts.length - 1 && counts[i] >= THRESHOLDS.amplitude.minBinCount;
    i++
  ) {
    const left = start + i / binsPerDecade;
    const width = 10 ** left * (10 ** (1 / binsPerDecade) - 1);
    logAmplitude.push(left + 0.5 / binsPerDecade);
    logDensity.push(Math.log10(counts[i] / width));
  }
  const slope =
    covariance(logAmplitude, logDensity) /
    covariance(logAmplitude, logAmplitude);
  const intercept = mean(logDensity) - slope * mean(logAmplitude);
  const missingTail =
    10 ** (intercept + (slope + 1) * Math.log10(max)) / (-slope - 1);
  return {
    slope,
    decades,
    topTruncation:
      slope < -1 && missingTail >= THRESHOLDS.amplitude.missingTailCount,
    insufficient: !Number.isFinite(slope),
  };
}

/** Floors a quotient, treating one within rounding error of an integer (0.3 / 0.1) as that integer. */
function snappedFloor(quotient: number) {
  const nearest = Math.round(quotient);
  return Math.abs(quotient - nearest) <= 1e-9 * Math.max(1, Math.abs(nearest))
    ? nearest
    : Math.floor(quotient);
}

export function fanoFactor(
  times: ArrayLike<number>,
  {
    windowSec = THRESHOLDS.fano.windowSec,
    duration,
  }: { windowSec?: number; duration: number },
) {
  if (!(windowSec > 0) || !Number.isFinite(duration)) return NaN;
  const windows = snappedFloor(duration / windowSec);
  if (windows < 2) return NaN;
  const counts = new Float64Array(windows);
  for (let i = 0; i < times.length; i++) {
    const bin = snappedFloor(times[i] / windowSec);
    if (bin >= 0 && bin < windows) counts[bin]++;
  }
  return covariance(counts, counts) / (windows * mean(counts));
}

function rmsEnvelope(x: Pcm, sr: number, targetHz: number) {
  const hop = Math.max(1, Math.round(sr / targetHz));
  const rate = sr / hop;
  const envelope = new Float64Array(Math.floor(x.length / hop));
  for (let i = 0; i < envelope.length; i++) {
    let energy = 0;
    for (let j = 0; j < hop; j++) energy += x[i * hop + j] ** 2;
    envelope[i] = Math.sqrt(energy / hop);
  }
  return { envelope, rate };
}

function repetitionEnvelope(x: Pcm, sr: number, band: Band) {
  const { envelope, rate } = rmsEnvelope(x, sr, 4 * band[1]);
  const dc = mean(envelope);
  for (let i = 0; i < envelope.length; i++) envelope[i] -= dc;
  return { envelope: bandPass(envelope, rate, band), rate };
}

export function envelopeAutocorr(
  x: Pcm,
  sr: number,
  {
    band = THRESHOLDS.repetition.band,
    lagRange = THRESHOLDS.repetition.lagRange,
    minOverlapSec = THRESHOLDS.repetition.minOverlapSec,
  }: { band?: Band; lagRange?: Band; minOverlapSec?: number } = {},
) {
  const { envelope, rate } = repetitionEnvelope(x, sr, band);
  // Near-end correlations use only the overlapping tail of the clip.
  const end = Math.min(
    Math.floor(lagRange[1] * rate),
    envelope.length - Math.ceil(rate * minOverlapSec),
  );
  const start = Math.max(1, Math.ceil(lagRange[0] * rate));
  const correlation = (lag: number) => {
    let product = 0;
    let firstEnergy = 0;
    let secondEnergy = 0;
    for (let i = lag; i < envelope.length; i++) {
      const first = envelope[i - lag];
      const second = envelope[i];
      product += first * second;
      firstEnergy += first * first;
      secondEnergy += second * second;
    }
    return product / Math.sqrt(firstEnergy * secondEnergy) || 0;
  };
  // No lag in range (clip too short): nothing was graded, so the peak is NaN, never a passing 0.
  if (start > end) return { peak: NaN, lag: NaN, lagsEvaluated: 0 };
  let peak = 0;
  let lag = 0;
  let lagsEvaluated = 0;
  let previous = correlation(start - 1);
  let current = correlation(start);
  for (let step = start; step <= end; step++) {
    lagsEvaluated++;
    const next = correlation(step + 1);
    if (current > peak && current >= previous && current >= next) {
      peak = current;
      lag = step / rate;
    }
    previous = current;
    current = next;
  }
  return { peak, lag, lagsEvaluated };
}

// Cross-correlation uses the 1–50 Hz RMS envelope, with full-window normalization at every lag.
export function windowCrossCorr(
  x: Pcm,
  sr: number,
  { windowSec = THRESHOLDS.repetition.windowSec }: { windowSec?: number } = {},
) {
  const { envelope, rate } = repetitionEnvelope(
    x,
    sr,
    THRESHOLDS.repetition.band,
  );
  const size = windowSamples(windowSec, rate);
  const windows: Float64Array[] = [];
  for (let i = 0; i + size <= envelope.length; i += size) {
    const frame = Float64Array.from(envelope.subarray(i, i + size));
    const dc = mean(frame);
    for (let j = 0; j < size; j++) frame[j] -= dc;
    const norm = Math.sqrt(
      frame.reduce((sum, value) => sum + value * value, 0),
    );
    if (norm) for (let j = 0; j < size; j++) frame[j] /= norm;
    windows.push(frame);
  }
  let peak = 0;
  for (let a = 0; a < windows.length; a++) {
    for (let b = a + 1; b < windows.length; b++) {
      for (let lag = 1 - size; lag < size; lag++) {
        let product = 0;
        for (let i = Math.max(0, -lag); i < Math.min(size, size - lag); i++)
          product += windows[a][i] * windows[b][i + lag];
        peak = Math.max(peak, Math.abs(product));
      }
    }
  }
  return windows.length >= 2 ? Math.min(1, peak) : NaN;
}

export function lappingDepth(x: Pcm, sr: number) {
  const { envelope, rate } = rmsEnvelope(
    bandPass(x, sr, THRESHOLDS.lapping.carrierBand),
    sr,
    40,
  );
  if (envelope.length < rate * THRESHOLDS.lapping.minDurationSec) return NaN;
  const dc = mean(envelope);
  if (!dc) return 0;
  const segment = Math.min(envelope.length, Math.round(8 * rate));
  const psd = welchPsd(
    envelope.map((value) => value - dc),
    rate,
    { segment },
  );
  const [lo, hi] = THRESHOLDS.lapping.modulationBand;
  let peakBin = 0;
  for (let i = 1; i + 1 < psd.psd.length; i++) {
    if (
      psd.frequencies[i] >= lo &&
      psd.frequencies[i] <= hi &&
      psd.psd[i] > psd.psd[peakBin] &&
      psd.psd[i] >= psd.psd[i - 1] &&
      psd.psd[i] >= psd.psd[i + 1]
    )
      peakBin = i;
  }
  if (!peakBin) return 0;
  // Integrate the Hann main lobe around the strongest modulation frequency.
  const peakHz = psd.frequencies[peakBin];
  const halfWidth = (2 * rate) / segment;
  const modulation = Math.min(
    1,
    Math.sqrt(2 * bandEnergy(psd, peakHz - halfWidth, peakHz + halfWidth)) / dc,
  );
  return 20 * Math.log10((1 + modulation) / (1 - modulation));
}

function meanSquare(x: Pcm) {
  let sum = 0;
  for (const sample of x) sum += sample ** 2;
  return sum / x.length;
}

export function distanceCheck(near: Pcm, far: Pcm, sr: number) {
  const energyDeltaDb = 10 * Math.log10(meanSquare(far) / meanSquare(near));
  const centroidDown =
    mean(shortTimeCentroid(far, sr)) < mean(shortTimeCentroid(near, sr));
  const eventRateDown =
    eventRate(detectEvents(far, sr).times, far.length / sr) <
    eventRate(detectEvents(near, sr).times, near.length / sr);
  const [lo, hi] = THRESHOLDS.distance.deltaDb;
  return {
    energyDeltaDb,
    centroidDown,
    eventRateDown,
    pass:
      energyDeltaDb >= lo &&
      energyDeltaDb <= hi &&
      centroidDown &&
      eventRateDown,
  };
}

export async function mp3Check(
  pcm: Pcm,
  sr: number,
  encode: (pcm: Pcm) => Pcm | Promise<Pcm>,
) {
  if (!pcm.length) throw new RangeError("MP3 comparison requires nonempty PCM");
  // Measure the original before encoding, and hand the encoder a copy it may mutate.
  const originalCrest = THRESHOLDS.crest.windowsSec.map(
    (windowSec) => crestFactorDb(pcm, sr, { windowSec }).median,
  );
  const before = detectEvents(pcm, sr).times.length;
  const decoded = await encode(pcm.slice());
  if (!decoded.length)
    throw new RangeError("MP3 comparison requires nonempty PCM");
  const crestDeltaDb = Math.max(
    ...THRESHOLDS.crest.windowsSec.map((windowSec, i) =>
      Math.abs(
        crestFactorDb(decoded, sr, { windowSec }).median - originalCrest[i],
      ),
    ),
  );
  const after = detectEvents(decoded, sr).times.length;
  const relativeCountError = Math.abs(after - before) / Math.max(1, before);
  return {
    crestDeltaDb,
    relativeCountError,
    pass:
      crestDeltaDb <= THRESHOLDS.mp3.crestDb &&
      relativeCountError <= THRESHOLDS.mp3.relativeCountError,
  };
}

export function lifecycleTrend(x: Pcm, sr: number) {
  const { segmentSec, relativeTolerance, eventTolerance } =
    THRESHOLDS.lifecycle;
  const size = windowSamples(segmentSec, sr);
  const count = Math.max(1, Math.ceil(x.length / size));
  const width = Math.ceil(x.length / count);
  const events = detectEvents(x, sr).times;
  const eventRates: number[] = [];
  const centroids: number[] = [];
  let event = 0;
  for (let start = 0; start < x.length; start += width) {
    const frame = x.subarray(start, start + width);
    const end = (start + frame.length) / sr;
    const previous = event;
    while (event < events.length && events[event] < end) event++;
    eventRates.push(((event - previous) * sr) / frame.length);
    centroids.push(mean(shortTimeCentroid(frame, sr)));
  }
  const nonIncreasing = (values: number[], absolute: number) =>
    values.length >= 2 &&
    values.every(
      (value, i) =>
        i === 0 || value <= values[i - 1] * (1 + relativeTolerance) + absolute,
    );
  const eventRateNonIncreasing = nonIncreasing(
    eventRates,
    width ? (eventTolerance * sr) / width : 0,
  );
  const centroidNonIncreasing = nonIncreasing(centroids, 0);
  return {
    eventRates,
    centroids,
    eventRateNonIncreasing,
    centroidNonIncreasing,
    pass: eventRateNonIncreasing && centroidNonIncreasing,
  };
}

export function doorCheck(closed: Pcm, open: Pcm, sr: number) {
  const closedPsd = welchPsd(closed, sr);
  const { highHz, dropDb, bodyBand, prominenceDb } = THRESHOLDS.door;
  const openEnergy = bandEnergy(welchPsd(open, sr), highHz, Infinity);
  const highDeltaDb =
    10 * Math.log10(bandEnergy(closedPsd, highHz, Infinity) / openEnergy);
  const { psd, frequencies, binHz } = closedPsd;
  const radius = Math.max(
    2,
    Math.round(THRESHOLDS.door.prominenceRadiusHz / binHz),
  );
  const bodyResonancesHz: number[] = [];
  for (let i = 2 * radius; i + 2 * radius < psd.length; i++) {
    if (frequencies[i] < bodyBand[0] || frequencies[i] > bodyBand[1]) continue;
    const center = psd.subarray(i - radius, i + radius + 1);
    if (
      center.some(
        (power, j) => power > psd[i] || (power === psd[i] && j < radius),
      )
    )
      continue;
    const side =
      (mean(psd.subarray(i - 2 * radius, i - radius)) +
        mean(psd.subarray(i + radius + 1, i + 2 * radius + 1))) /
      2;
    if (10 * Math.log10(mean(center) / side) >= prominenceDb)
      bodyResonancesHz.push(frequencies[i]);
  }
  return {
    highDeltaDb,
    bodyResonancesHz,
    pass: highDeltaDb <= -dropDb && bodyResonancesHz.length > 0,
  };
}

export function sanity(x: Pcm | Stereo, sr: number) {
  const channels = "left" in x ? [x.left, x.right] : [x];
  let dc = 0;
  let nonFinite = 0;
  let longest = 0;
  for (const channel of channels) {
    let sum = 0;
    let run = 0;
    for (const sample of channel) {
      if (Number.isFinite(sample)) sum += sample;
      else nonFinite++;
      run = sample === 0 ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    dc = Math.max(dc, Math.abs(sum / channel.length));
  }
  const longestSilenceSec = longest / sr;
  return {
    dc,
    nonFinite,
    longestSilenceSec,
    pass:
      nonFinite === 0 &&
      dc < THRESHOLDS.sanity.dc &&
      longestSilenceSec <= THRESHOLDS.sanity.silenceSec,
  };
}

type Row = {
  check: string;
  value: unknown;
  expected: string | null;
  pass: boolean | null;
};

function measure(
  pcm: Pcm | Stereo,
  sr: number,
  archetype?: Archetype,
  minOverlapSec: number = THRESHOLDS.repetition.minOverlapSec,
  crackleEvents?: ReturnType<typeof detectEvents>,
): Row[] {
  const x = "left" in pcm ? toMono(pcm.left, pcm.right) : pcm;
  const rows: Row[] = [];
  function add(
    check: string,
    value: unknown,
    expected: string | null = null,
    pass: boolean | null = null,
  ) {
    rows.push({ check, value, expected, pass });
  }
  function range(check: string, value: number, bounds?: Band) {
    if (bounds)
      add(
        check,
        value,
        `${bounds[0]} to ${bounds[1]}`,
        value >= bounds[0] && value <= bounds[1],
      );
    else add(check, value);
  }

  const signalSanity = sanity(pcm, sr);
  const { dc, silenceSec } = THRESHOLDS.sanity;
  add(
    "Sanity",
    signalSanity,
    archetype ? `|DC| < ${dc}, no NaN/Inf, silence ≤ ${silenceSec} s` : null,
    archetype ? signalSanity.pass : null,
  );
  if (signalSanity.nonFinite || !x.length) return rows;

  const psd = welchPsd(x, sr);
  range(
    "30–400 Hz tilt (dB/oct)",
    tilt(psd, ...THRESHOLDS.tilt.lowBand),
    archetype === "wood" ? THRESHOLDS.tilt.wood : undefined,
  );
  add("400–4000 Hz tilt (dB/oct)", tilt(psd, ...THRESHOLDS.tilt.highBand));
  add(
    "Roar band contrast (dB)",
    10 *
      Math.log10(
        bandEnergy(psd, ...THRESHOLDS.roar.lowBand) /
          bandEnergy(psd, ...THRESHOLDS.roar.highBand),
      ),
  );
  if (sr / 2 > 16000) {
    add(
      "Above 16 kHz relative to 2–8 kHz (dB)",
      10 *
        Math.log10(
          bandEnergy(psd, 16000, sr / 2) / bandEnergy(psd, 2000, 8000),
        ),
    );
  }
  add("Mean short-time centroid (Hz)", mean(shortTimeCentroid(x, sr)));
  for (const windowSec of THRESHOLDS.crest.windowsSec) {
    const bounds =
      archetype && archetype !== "stove"
        ? THRESHOLDS.crest[archetype]
        : undefined;
    range(
      `Median crest (${windowSec} s, dB)`,
      crestFactorDb(x, sr, { windowSec }).median,
      bounds,
    );
  }

  const events = crackleEvents ?? detectEvents(x, sr);
  const duration = x.length / sr;
  add("Event rate (Hz)", eventRate(events.times, duration));
  const amplitude = amplitudeSlope(events.amplitudes);
  if (archetype === "wood") {
    const { slope, minDecades } = THRESHOLDS.amplitude;
    add(
      "Amplitude distribution",
      amplitude,
      `PDF slope ${slope[0]} to ${slope[1]}, ≥ ${minDecades} decades, upper truncation`,
      !amplitude.insufficient &&
        amplitude.slope >= slope[0] &&
        amplitude.slope <= slope[1] &&
        amplitude.topTruncation,
    );
  } else add("Amplitude distribution", amplitude);
  const fano = fanoFactor(events.times, { duration });
  if (archetype === "wood")
    add(
      "Fano factor",
      fano,
      `> ${THRESHOLDS.fano.wood}`,
      fano > THRESHOLDS.fano.wood,
    );
  else if (archetype === "electric")
    add(
      "Fano factor",
      fano,
      `< ${THRESHOLDS.fano.electric}`,
      fano < THRESHOLDS.fano.electric,
    );
  else add("Fano factor", fano);

  const repeat = envelopeAutocorr(x, sr, { minOverlapSec });
  const cross = windowCrossCorr(x, sr);
  const { peak, windowSec, cross: maxCross } = THRESHOLDS.repetition;
  add(
    "Envelope autocorrelation",
    repeat,
    archetype ? `peak ≤ ${peak}` : null,
    // A clip too short for any lag is ungraded (n/a), not a pass.
    archetype && repeat.lagsEvaluated > 0 ? repeat.peak <= peak : null,
  );
  add(
    `Envelope cross-correlation (${windowSec} s)`,
    cross,
    archetype ? `< ${maxCross}` : null,
    archetype && Number.isFinite(cross) ? cross < maxCross : null,
  );
  const depth = lappingDepth(x, sr);
  const depthDb = THRESHOLDS.lapping.depthDb;
  add(
    "Lapping depth (dB)",
    depth,
    archetype === "wood" ? `≥ ${depthDb}` : null,
    archetype === "wood" ? depth >= depthDb : null,
  );
  return rows;
}

export function runArchetypeChecks(
  pcm: Pcm | Stereo,
  sr: number,
  archetype: Archetype,
): Row[] {
  return measure(pcm, sr, archetype);
}

export function formatTable(rows: readonly Row[]): string {
  const display = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value)
      ? value.toFixed(3)
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  const cells = [
    ["Check", "Value", "Expected", "Result"],
    ...rows.map(({ check, value, expected, pass }) => [
      check,
      display(value),
      expected ?? "",
      pass === null ? (expected === null ? "" : "n/a") : pass ? "PASS" : "FAIL",
    ]),
  ];
  const widths = cells[0].map((_, i) =>
    cells.reduce((width, row) => Math.max(width, row[i].length), 0),
  );
  return cells
    .map((row) =>
      row
        .map((cell, i) => cell.padEnd(widths[i]))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}

export function readWav(bytes: Uint8Array | ArrayBuffer) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = (offset: number) =>
    String.fromCharCode(...data.subarray(offset, offset + 4));
  const invalid = () => new Error("Invalid or truncated RIFF/WAVE file");
  if (data.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE")
    throw invalid();
  const end = view.getUint32(4, true) + 8;
  if (end > data.length || end < 12) throw invalid();
  let fmt = -1;
  let start = -1;
  let length = 0;
  let formatLength = 0;
  for (let offset = 12; offset + 8 <= end; ) {
    const size = view.getUint32(offset + 4, true);
    const payload = offset + 8;
    if (payload + size > end) throw invalid();
    if (tag(offset) === "fmt ") {
      fmt = payload;
      formatLength = size;
    } else if (tag(offset) === "data") {
      start = payload;
      length = size;
    }
    offset = payload + size + (size % 2);
  }
  if (fmt < 0 || start < 0 || formatLength < 16) throw invalid();
  let format = view.getUint16(fmt, true);
  const channels = view.getUint16(fmt + 2, true);
  const sampleRate = view.getUint32(fmt + 4, true);
  const align = view.getUint16(fmt + 12, true);
  const bits = view.getUint16(fmt + 14, true);
  if (
    format === 0xfffe &&
    formatLength >= 40 &&
    view.getUint16(fmt + 16, true) >= 22
  ) {
    const guidTail = [0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113];
    if (guidTail.every((byte, i) => data[fmt + 26 + i] === byte))
      format = view.getUint16(fmt + 24, true);
  }
  if (
    !(
      (format === 1 && [16, 24, 32].includes(bits)) ||
      (format === 3 && bits === 32)
    ) ||
    (channels !== 1 && channels !== 2)
  )
    throw new Error("Unsupported WAV encoding or channel count");
  const stride = bits / 8;
  if (!sampleRate || align !== channels * stride || length % align)
    throw invalid();

  function sample(offset: number) {
    if (format === 3) return view.getFloat32(offset, true);
    if (bits === 16) return view.getInt16(offset, true) / 2 ** 15;
    if (bits === 32) return view.getInt32(offset, true) / 2 ** 31;
    const raw = view.getUint16(offset, true) | (view.getInt8(offset + 2) << 16);
    return raw / 2 ** 23;
  }

  const left = new Float64Array(length / align);
  const right = channels === 2 ? new Float64Array(left.length) : undefined;
  for (let i = 0; i < left.length; i++) {
    left[i] = sample(start + i * align);
    if (right) right[i] = sample(start + i * align + stride);
  }
  return { sampleRate, left, right, pcm: right ? toMono(left, right) : left };
}

if (import.meta.main) {
  try {
    const [path, ...args] = Bun.argv.slice(2);
    if (!path || path.startsWith("--"))
      throw new Error(
        "Usage: bun tools/fire-metrics.ts <file.wav> [--json] [--archetype wood|gas|electric|embers|stove]",
      );
    let json = false;
    let archetype: Archetype | undefined;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--json") json = true;
      else if (args[i] === "--archetype") {
        const name = args[++i];
        archetype = ARCHETYPES.find((candidate) => candidate === name);
        if (!archetype)
          throw new Error(`Invalid archetype: ${name ?? "(missing)"}`);
      } else throw new Error(`Unknown option: ${args[i]}`);
    }
    const { sampleRate, left, right } = readWav(
      await Bun.file(path).arrayBuffer(),
    );
    const rows = measure(right ? { left, right } : left, sampleRate, archetype);
    console.log(json ? JSON.stringify(rows, null, 2) : formatTable(rows));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

export const FIRE_ARCHETYPES = {
  "fire/wood-hearth": "wood",
  "fire/wood-stove": "stove",
  "fire/stove-open": "stove",
  "fire/gas-log": "gas",
  "fire/coal-grate": "embers",
  "fire/electric-flame": "electric",
  "fire/campfire": "wood",
  "fire/bonfire": "wood",
  "fire/fire-pit": "wood",
  "fire/chiminea": "wood",
  "fire/candle": "gas",
  "fire/torch": "wood",
  "fire/forge": "stove",
  "fire/sauna-stove": "stove",
  "fire/leaf-pile": "wood",
  "fire/embers": "embers",
  "fire/yule-log": "wood",
} as const satisfies Record<FirePresetId, Archetype>;

export function measurementRender(
  id: FirePresetId,
  seconds: number,
  patch?: (p: FireParams) => void,
  startSec = 0,
) {
  const mix = structuredClone(FIRE_PRESETS[id]);
  const params = mix.layers[0].params;
  patch?.(params);
  const chunk = fireDirector(fireSlice(mix.seed, params), startSec, seconds);
  const engine = new Engine({
    sampleRate: SAMPLE_RATE,
    seed: mix.seed,
    startSec,
  });
  engine.setMix(mix, 0);
  engine.pushFireTimeline(chunk);
  const left = new Float32Array(seconds * SAMPLE_RATE),
    right = new Float32Array(left.length);
  for (let at = 0; at < left.length; at += 128) {
    const n = Math.min(128, left.length - at);
    engine.render(left.subarray(at, at + n), right.subarray(at, at + n), n);
  }
  return { left, right, chunk };
}

async function decodeStream(left: Float32Array, right: Float32Array) {
  const encoder = await createMp3Encoder();
  const bytes = Buffer.concat([encoder.encode(left, right), encoder.flush()]);
  // MPEG-1 Layer III bitrate index 9 is 128 kbps.
  if (bytes[0] !== 0xff || (bytes[1] & 0xfe) !== 0xfa || bytes[2] >>> 4 !== 9)
    throw new Error("Expected a 128 kbps MPEG-1 Layer III stream");
  const proc = Bun.spawnSync(
    [
      "ffmpeg",
      "-v",
      "error",
      "-xerror",
      "-f",
      "mp3",
      "-i",
      "pipe:0",
      "-f",
      "f32le",
      "-ac",
      "2",
      "pipe:1",
    ],
    { stdin: bytes, maxBuffer: (left.length + 4096) * 8 },
  );
  if (proc.exitCode !== 0)
    throw new Error(`ffmpeg MP3 decode failed: ${proc.stderr.toString()}`);
  const data = proc.stdout;
  if (data.length % 8) throw new Error("Partial stereo frame from ffmpeg");
  const frames = new Float32Array(
    data.buffer,
    data.byteOffset,
    data.length / 4,
  );
  return frames;
}

async function streamDelay() {
  const impulse = new Float32Array(8192);
  impulse[2048] = 0.8;
  const decoded = await decodeStream(impulse, impulse);
  let largest = 0;
  for (let i = 0; i < decoded.length; i += 2)
    if (Math.abs(decoded[i]) > Math.abs(decoded[largest])) largest = i;
  return largest / 2 - 2048;
}

async function decodedChannels(
  pcm: { left: Float32Array; right: Float32Array },
  delay: number,
) {
  const decoded = await decodeStream(pcm.left, pcm.right);
  if (delay < 0 || decoded.length / 2 < pcm.left.length + delay)
    throw new Error("MP3 alignment exceeds decoded length");
  const channel = (ch: number) =>
    Float32Array.from(
      { length: pcm.left.length },
      (_, i) => decoded[2 * (i + delay) + ch],
    );
  return { left: channel(0), right: channel(1) };
}

async function codecRows(pcm: Pcm, decoded: Pcm): Promise<Row[]> {
  const check = await mp3Check(pcm, SAMPLE_RATE, () => decoded);
  const before = bandEnergyDb(pcm, SAMPLE_RATE, 2000, 8000);
  const after = bandEnergyDb(decoded, SAMPLE_RATE, 2000, 8000);
  const delta = after - before;
  return [
    {
      check: "Median crest change (dB)",
      value: check.crestDeltaDb,
      expected: "≤ 2 dB",
      pass: check.crestDeltaDb <= THRESHOLDS.mp3.crestDb,
    },
    {
      check: "Event count relative error",
      value: check.relativeCountError,
      expected: "≤ 0.15",
      pass: check.relativeCountError <= THRESHOLDS.mp3.relativeCountError,
    },
    {
      check: "2–8 kHz energy change (dB)",
      value: delta,
      expected: "absolute change ≤ 1 dB",
      pass: Math.abs(delta) <= 1,
    },
  ];
}

export const MP3_CI_PRESETS: FirePresetId[] = [
  "fire/wood-hearth",
  "fire/campfire",
  "fire/wood-stove",
  "fire/gas-log",
  "fire/electric-flame",
];
export async function presetMp3Checks(id: FirePresetId, seconds: number) {
  const pcm = measurementRender(id, seconds);
  const decoded = await decodedChannels(pcm, await streamDelay());
  return codecRows(
    toMono(pcm.left, pcm.right),
    toMono(decoded.left, decoded.right),
  );
}

// Replay the wood scheduler with the same director. Excitation includes every
// audible tick, pop and thump; sizzles are published separately.
function crackleFrames(
  id: FirePresetId,
  chunk: ReturnType<typeof fireDirector>,
  params = FIRE_PRESETS[id].layers[0].params,
) {
  const voice = new FireVoice(
    { rate: SAMPLE_RATE, seed: chunk.seed, quality: 2 },
    FIRE_COMPONENTS.filter((c) => c.id === "crackle"),
  );
  voice.setParams(params, 0);
  voice.timeline.push(chunk, 0);
  const events: FireEngineEvent[] = [];
  const frames: number[] = [];
  const ctx = {
    frame: 0,
    timeSec: 0,
    windGust: 0.5,
    rainPresent: false,
    rainLevel: 0,
    layerGain: 1,
    quality: 2 as const,
  };
  for (; ctx.frame < chunk.t1 * SAMPLE_RATE; ctx.frame += 128) {
    ctx.timeSec = ctx.frame / SAMPLE_RATE;
    voice.block(ctx);
    const { excite } = voice.drive;
    for (let i = 0; i < excite.count; i++)
      frames.push(ctx.frame + excite.at[i]);
    events.length = 0;
    voice.ring.drain(events);
    for (const e of events) if (e.kind === "sizzle") frames.push(e.frame);
  }
  return frames.sort((a, b) => a - b);
}

export function crackleCount(
  id: FirePresetId,
  chunk: ReturnType<typeof fireDirector>,
  params = FIRE_PRESETS[id].layers[0].params,
) {
  return crackleFrames(id, chunk, params).length;
}

function woodReference(
  id: FirePresetId,
  chunk: ReturnType<typeof fireDirector>,
  seconds: number,
) {
  if (woodFraction(FIRE_PRESETS[id].layers[0].params.fuel) <= 0.5) return null;
  const muted = measurementRender(id, seconds, (p) => {
    p.burn.crackle = 0;
  });
  return { frames: crackleFrames(id, chunk), muted };
}

type ReportMetric = Row & { preset: string; domain: string };
type Domain = "PCM" | "MP3";
function audioRow(
  check: string,
  value: unknown,
  expected: string,
  pass: boolean,
): Row {
  return { check, value, expected, pass };
}

async function domains(
  pcm: { left: Float32Array; right: Float32Array },
  delay: number | null,
) {
  const entries: [Domain, { left: Float32Array; right: Float32Array }][] = [
    ["PCM", pcm],
  ];
  if (delay !== null) entries.push(["MP3", await decodedChannels(pcm, delay)]);
  return entries;
}

function measuredEvents(x: Pcm) {
  return detectEvents(x, SAMPLE_RATE).times;
}

export function eventTimingPeak(
  times: number[],
  seconds: number,
  minOverlapSec = THRESHOLDS.repetition.minOverlapSec,
) {
  const rate = 100,
    counts = new Float64Array(seconds * rate);
  for (const time of times)
    counts[Math.min(counts.length - 1, Math.floor(time * rate + 1e-6))]++;
  if (!times.length) return null;
  let peak: number | null = null;
  for (
    let lag = 10;
    lag <= Math.min(6000, counts.length - rate * minOverlapSec);
    lag++
  ) {
    let cross = 0,
      a = 0,
      b = 0,
      sumA = 0,
      sumB = 0;
    for (let i = lag; i < counts.length; i++) {
      const first = counts[i - lag],
        second = counts[i];
      cross += first * second;
      a += first * first;
      b += second * second;
      sumA += first;
      sumB += second;
    }
    const n = counts.length - lag;
    const variance = (a - (sumA * sumA) / n) * (b - (sumB * sumB) / n);
    if (sumA >= 5 && sumB >= 5 && variance > 0)
      peak = Math.max(
        peak ?? 0,
        (cross - (sumA * sumB) / n) / Math.sqrt(variance),
      );
  }
  return peak;
}

function presetSignalChecks(
  id: FirePresetId,
  signal: Stereo,
  x: Pcm,
  reference: { frames: number[]; muted: Pcm } | null,
  seconds: number,
) {
  const raw = detectEvents(x, SAMPLE_RATE);
  const paired =
    reference &&
    audibleWoodOnsets(x, reference.muted, SAMPLE_RATE, reference.frames);
  const rows = measure(
    signal,
    SAMPLE_RATE,
    FIRE_ARCHETYPES[id],
    THRESHOLDS.repetition.minOverlapSec,
    paired?.events ?? raw,
  );
  const events = (paired?.events ?? raw).times;
  if (reference && paired) {
    const scheduled = reference.frames.length;
    const relativeError =
      Math.abs(events.length - paired.audible) / Math.max(1, paired.audible);
    rows.push(
      {
        check: "Detected vs scheduled wood onsets",
        value: {
          detected: raw.times.length,
          scheduled,
          relativeError:
            Math.abs(raw.times.length - scheduled) / Math.max(1, scheduled),
        },
        expected: null,
        pass: null,
      },
      audioRow(
        "Detected vs audible scheduled wood onsets",
        { detected: events.length, audible: paired.audible, relativeError },
        "at least one audible onset; relative error ≤ 0.25",
        paired.audible > 0 && relativeError <= THRESHOLDS.events.relativeError,
      ),
    );
  }
  const repeat = eventTimingPeak(
    events,
    seconds,
    THRESHOLDS.repetition.minOverlapSec,
  );
  const foley = FIRE_PRESETS[id].layers[0].params.foley;
  const periodicFoley = foley.clock > 0 || foley.kettle > 0;
  if (periodicFoley)
    for (const row of rows) {
      if (
        row.check.startsWith("Envelope autocorrelation") ||
        row.check.startsWith("Envelope cross-correlation")
      ) {
        row.expected = null;
        row.pass = null;
      }
    }
  rows.push({
    check: "Event timing autocorrelation (10 ms bins)",
    value: { peak: repeat, events: events.length },
    expected: periodicFoley ? null : "peak ≤ 0.3",
    pass: repeat === null || periodicFoley ? null : repeat <= 0.3,
  });
  return rows;
}

export function presetPcmChecks(id: FirePresetId, seconds: number) {
  const pcm = measurementRender(id, seconds);
  const reference = woodReference(id, pcm.chunk, seconds);
  return presetSignalChecks(
    id,
    pcm,
    toMono(pcm.left, pcm.right),
    reference && {
      frames: reference.frames,
      muted: toMono(reference.muted.left, reference.muted.right),
    },
    seconds,
  );
}

export async function runFireArchetypeReport() {
  const seconds = 60;
  const delay = Bun.which("ffmpeg") ? await streamDelay() : null;
  const codec = {
    encoder: "wasm-media-encoders (production stereo CBR)",
    bitrateKbps: STREAM_MP3_KBPS,
    decoder: "ffmpeg",
    alignmentSamples: delay,
    status:
      delay === null ? "skipped (ffmpeg decoder unavailable)" : "measured",
    spectrumBasis:
      "A ±1 dB limit permits a power ratio of 0.79–1.26 across the 2–8 kHz crackle band, well inside the 16 kHz tick ceiling.",
  };
  const results: ReportMetric[] = [];
  const crackleControls: Partial<
    Record<FirePresetId, ReturnType<typeof crackleMuteComparison>>
  > = {};
  const append = (preset: string, domain: string, rows: Row[]) => {
    for (const row of rows) results.push({ preset, domain, ...row });
  };
  for (const id of Object.keys(FIRE_ARCHETYPES) as FirePresetId[]) {
    const pcm = measurementRender(id, seconds);
    const original = toMono(pcm.left, pcm.right);
    const reference = woodReference(id, pcm.chunk, seconds);
    const mutedDomains = new Map<Domain, Pcm>();
    if (reference) {
      for (const [domain, signal] of await domains(reference.muted, delay)) {
        const muted = toMono(signal.left, signal.right);
        mutedDomains.set(domain, muted);
        if (domain === "PCM")
          crackleControls[id] = crackleMuteComparison(
            original,
            muted,
            SAMPLE_RATE,
          );
      }
    }
    for (const [domain, signal] of await domains(pcm, delay)) {
      const x = domain === "PCM" ? original : toMono(signal.left, signal.right);
      const muted = mutedDomains.get(domain);
      const rows = presetSignalChecks(
        id,
        signal,
        x,
        reference && muted ? { frames: reference.frames, muted } : null,
        seconds,
      );
      if (domain === "MP3") append(id, "codec", await codecRows(original, x));
      append(id, domain, rows);
    }
  }

  type Sweep = "intensity" | "crackle" | "distance" | "door";
  const controls: Record<Sweep, number[]> = {
    intensity: [0.2, 0.4, 0.6, 0.8, 1],
    crackle: [0, 0.25, 0.5, 0.75, 1],
    distance: [1, 2, 4, 6, 8],
    door: [0, 0.25, 0.5, 0.75, 1],
  };
  for (const [name, values] of Object.entries(controls) as [
    Sweep,
    number[],
  ][]) {
    const id = name === "door" ? "fire/wood-stove" : "fire/wood-hearth";
    const centroids: Record<Domain, number[]> = { PCM: [], MP3: [] };
    const rates: Record<Domain, number[]> = { PCM: [], MP3: [] };
    const first: Partial<Record<Domain, Pcm>> = {};
    for (const value of values) {
      const pcm = measurementRender(id, seconds, (p) => {
        if (name === "door") p.stove.door = value;
        else if (name === "crackle") p.burn.crackle = value;
        else p.fire[name] = value;
      });
      for (const [domain, signal] of await domains(pcm, delay)) {
        const x = toMono(signal.left, signal.right);
        centroids[domain].push(mean(shortTimeCentroid(x, SAMPLE_RATE)));
        if (name === "intensity" || name === "distance")
          rates[domain].push(measuredEvents(x).length / seconds);
        if (name !== "door" && name !== "distance") continue;
        if (value === values[0]) first[domain] = x;
        const initial = first[domain];
        if (value !== values[values.length - 1] || !initial) continue;
        if (name === "door") {
          const measure = doorCheck(initial, x, SAMPLE_RATE);
          append(id, domain, [
            audioRow(
              "Closed door high-band change (dB)",
              measure.highDeltaDb,
              "≤ −6 dB",
              measure.highDeltaDb <= -6,
            ),
            audioRow(
              "Closed door body resonances (Hz)",
              {
                count: measure.bodyResonancesHz.length,
                hz: measure.bodyResonancesHz,
              },
              "≥ 1 resonance at 80–1200 Hz",
              measure.bodyResonancesHz.length > 0,
            ),
          ]);
        } else {
          const m = distanceCheck(initial, x, SAMPLE_RATE);
          append(id, domain, [
            audioRow(
              "1 m to 8 m energy change (dB)",
              m.energyDeltaDb,
              "−20 to −16 dB",
              m.energyDeltaDb >= -20 && m.energyDeltaDb <= -16,
            ),
            audioRow(
              "1 m to 8 m event rate (Hz)",
              rates[domain],
              "8 m < 1 m",
              m.eventRateDown,
            ),
            audioRow(
              "1 m to 8 m centroid (Hz)",
              centroids[domain],
              "8 m < 1 m",
              m.centroidDown,
            ),
          ]);
        }
      }
    }
    for (const domain of ["PCM", "MP3"] as const) {
      if (!centroids[domain].length) continue;
      const rho =
        spearman(values, centroids[domain]) * (name === "distance" ? -1 : 1);
      append(id, domain, [
        audioRow(
          `${name} centroid sweep`,
          {
            settings: values,
            centroidsHz: centroids[domain],
            directionalRho: rho,
          },
          "directional Spearman ρ ≥ 0.8",
          rho >= 0.8,
        ),
      ]);
      if (name === "intensity") {
        const normalized = rates[domain].map((r, i) => r / values[i] ** 1.5);
        const scale = percentile(normalized, 0.5);
        const maxError = Math.max(
          ...normalized.map((r) => Math.abs(r / scale - 1)),
        );
        append(id, domain, [
          audioRow(
            "Event rate vs intensity^1.5",
            {
              settings: values,
              ratesHz: rates[domain],
              maxRelativeError: maxError,
            },
            "≤ 0.25 error around median proportionality coefficient",
            maxError <= 0.25,
          ),
        ]);
      }
    }
  }

  const roar = measurementRender("fire/wood-hearth", seconds, (p) => {
    p.burn.roar = 1;
  });
  for (const [domain, signal] of await domains(roar, delay)) {
    const psd = welchPsd(toMono(signal.left, signal.right), SAMPLE_RATE);
    const contrast =
      10 *
      Math.log10(
        bandEnergy(psd, ...THRESHOLDS.roar.lowBand) /
          bandEnergy(psd, ...THRESHOLDS.roar.highBand),
      );
    append("fire/wood-hearth", domain, [
      audioRow(
        "High roar band contrast (dB)",
        contrast,
        "10 to 25 dB",
        contrast >= 10 && contrast <= 25,
      ),
    ]);
  }

  const sleep = measurementRender("fire/embers", 610, (p) => {
    p.life.mode = "sleep";
    p.life.sleepMin = 10;
  });
  const curves = sleep.chunk.curves.burn ?? [];
  const endBurn = curves.find(([t]) => t === 600)?.[1];
  append("fire/embers", "director", [
    audioRow("Sleep burn floor at 600 s", endBurn, "0.08", endBurn === 0.08),
  ]);
  const sleepRates: Record<Domain, number[]> = { PCM: [], MP3: [] },
    sleepCentroids: Record<Domain, number[]> = { PCM: [], MP3: [] };
  // Keep the entire 610 s render continuous. Bound decoder buffers to one minute.
  for (let sec = 0; sec < 610; sec += 60) {
    const from = sec * SAMPLE_RATE,
      end = Math.min(610, sec + 60) * SAMPLE_RATE;
    const clip = {
      left: sleep.left.subarray(from, end),
      right: sleep.right.subarray(from, end),
    };
    for (const [domain, signal] of await domains(clip, delay)) {
      const trace = lifecycleTrend(
        toMono(signal.left, signal.right),
        SAMPLE_RATE,
      );
      sleepRates[domain].push(...trace.eventRates);
      sleepCentroids[domain].push(...trace.centroids);
    }
  }
  for (const domain of ["PCM", "MP3"] as const) {
    if (!sleepRates[domain].length) continue;
    for (const [label, trace, slack] of [
      ["event rate (Hz)", sleepRates[domain], 0.1],
      ["centroid (Hz)", sleepCentroids[domain], 0],
    ] as const) {
      const worst = Math.max(
        ...trace.slice(1).map((v, i) => v - 1.1 * trace[i]),
      );
      append("fire/embers", domain, [
        audioRow(
          `Sleep ${label} in 10 s windows`,
          { trace, maxExcess: worst },
          `next ≤ 1.1 × previous + ${slack}`,
          worst <= slack,
        ),
      ]);
    }
  }
  return {
    mapping: FIRE_ARCHETYPES,
    crackleControls,
    seconds,
    codec,
    results,
    limitations: [
      "Clock- and kettle-bearing scenes report repetition diagnostically. Event-timing Pearson correlation is centered for each lag and requires at least five events and nonzero variance on both sides of each overlap.",
      "Coal grate uses the embers proxy, candle the gas proxy, and the forge the stove proxy. The scheduled-onset comparison counts wood voices only.",
      "Sleep uses a continuous 610 s render and the minimum 10 minute sleep arc. MP3 sleep trends use delay-aligned encodes in successive one-minute sections.",
    ],
  };
}
