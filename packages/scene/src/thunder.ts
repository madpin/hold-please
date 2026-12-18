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
export function thunderRangeKm(
  centreKm: number,
  value: number,
  clampEnds = true,
) {
  const k = Math.exp(Z90 * thunderSigma(value));
  return {
    nearKm: clampEnds ? Math.max(distance.min, centreKm / k) : centreKm / k,
    farKm: clampEnds ? Math.min(distance.max, centreKm * k) : centreKm * k,
  };
}

/** Smallest far/near ratio a `thunder.spread` of 0 can describe. */
export const MIN_RANGE_RATIO = Math.exp(2 * Z90 * thunderSigma(spread.min));

const clampKm = (km: number) =>
  Math.max(distance.min, Math.min(distance.max, km));

/**
 * The `thunder.distance` and `thunder.spread` that place the 90 % interval on [nearKm, farKm].
 * The ends are ordered and, unless `clampEnds` is false, limited to the distance range;
 * `distance` and `spread` always stay inside their ranges.
 */
export function thunderParamsFromRange(
  nearKm: number,
  farKm: number,
  clampEnds = true,
) {
  const floor = (km: number) => Math.max(1e-9, km);
  const a = Math.min(nearKm, farKm);
  const b = Math.max(nearKm, farKm);
  const near = clampEnds ? clampKm(a) : floor(a);
  const far = clampEnds ? clampKm(b) : floor(b);
  const sigma = Math.log(far / near) / (2 * Z90);
  return {
    distance: clampKm(Math.sqrt(near * far)),
    spread: Math.max(spread.min, Math.min(spread.max, (sigma - 0.25) / 0.5)),
  };
}
