// Rain reference gains and the master soft limiter.
import { tanh } from "./dsp/math";

export const DROP_TRIM = 0.35;
export const BED_TRIM = 0.092;
export const PATTER_TRIM = 0.078;
export const LIMITER_KNEE = 0.5011872336272722;
export const LIMITER_CEILING = 0.9440608762859234;
const HEADROOM = LIMITER_CEILING - LIMITER_KNEE;

export function limit(sample: number): number {
  const magnitude = Math.abs(sample);
  if (magnitude < 1e-30) return 0;
  if (magnitude <= LIMITER_KNEE) return sample;
  const limited =
    LIMITER_KNEE + HEADROOM * tanh((magnitude - LIMITER_KNEE) / HEADROOM);
  return sample < 0 ? -limited : limited;
}

export const THUNDER_TRIM = 100;
export const CRACK_TRIM = 6;
