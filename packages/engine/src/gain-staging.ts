// Rain reference gains and the master soft limiter.
import { tanh } from "./dsp/math";

export const PAIR_TRIM_DB = -3;
export const DROP_TRIM = 0.35;
export const BED_TRIM = 0.092;
export const PATTER_TRIM = 0.078;
export const LIMITER_KNEE = 0.5011872336272722;
export const LIMITER_CEILING = 0.9440608762859234;
export const HEADROOM = LIMITER_CEILING - LIMITER_KNEE;

// Leave margin below −1 dBFS for 16-bit quantization of directed mixes.
export const DIRECTED_HEADROOM = 0.89 - LIMITER_KNEE;
export const FIRE_HEADROOM = 10 ** (-3.1 / 20) - LIMITER_KNEE;

// A quiet cell can place an entire preset below its calibrated RMS range.
// Interpolate linear gain from +2.5 dB at m = 0.3 to unity at m = 1.
export function profileGain(m: number) {
  return 1 + 0.333521432163324 * Math.max(0, Math.min(1, (1 - m) / 0.7));
}

export function limit(sample: number, headroom = HEADROOM): number {
  const magnitude = Math.abs(sample);
  if (magnitude < 1e-30) return 0;
  if (magnitude <= LIMITER_KNEE) return sample;
  const limited =
    LIMITER_KNEE + headroom * tanh((magnitude - LIMITER_KNEE) / headroom);
  return sample < 0 ? -limited : limited;
}

export const THUNDER_TRIM = 100;
export const CRACK_TRIM = 6;
