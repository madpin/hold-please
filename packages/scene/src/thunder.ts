// Per-strike thunder distance distribution as the player and the prompt describe it.
import { PARAMS } from "./params";

const { distance, spread } = PARAMS.thunder;
// 5th and 95th percentile of a standard normal.
const Z90 = 1.645;

/** Log-normal sigma of the strike distance for a `thunder.spread` value. */
export function thunderSigma(value: number) {
  return 0.25 + 0.5 * value;
}

/** Distances in km between which 90 % of a storm's strikes land (before the storm profile). */
export function thunderRangeKm(centreKm: number, value: number) {
  const k = Math.exp(Z90 * thunderSigma(value));
  return {
    nearKm: Math.max(distance.min, centreKm / k),
    farKm: Math.min(distance.max, centreKm * k),
  };
}

/** Smallest far/near ratio a `thunder.spread` of 0 can describe. */
export const MIN_RANGE_RATIO = Math.exp(2 * Z90 * thunderSigma(spread.min));

/** The `thunder.distance` and `thunder.spread` that place the 90 % interval on [nearKm, farKm]. */
export function thunderParamsFromRange(nearKm: number, farKm: number) {
  const near = Math.max(distance.min, Math.min(nearKm, farKm));
  const far = Math.min(distance.max, Math.max(nearKm, farKm));
  const sigma = Math.log(far / near) / (2 * Z90);
  return {
    distance: Math.sqrt(near * far),
    spread: Math.max(spread.min, Math.min(spread.max, (sigma - 0.25) / 0.5)),
  };
}
