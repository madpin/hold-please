// Display units for player controls.
import {
  formatParameterValue,
  PARAMS,
  type ParameterPath,
  thunderParamsFromRange,
  thunderRangeKm,
} from "@hold-please/scene";

export function quantity(
  value: number,
  unit: "min" | "s" | "strikes/min" | "%",
  digits?: number,
) {
  const number = digits === undefined ? String(value) : value.toFixed(digits);
  if (unit === "%") return `${Math.round(value * 100)}%`;
  if (unit === "strikes/min")
    return `${Number(number)} ${Number(number) === 1 ? "strike" : "strikes"}/min`;
  return `${number} ${unit}`;
}

export function sliderValue(path: ParameterPath, value: number, unit: string) {
  if (path === "thunder.rate") return quantity(value, "strikes/min", 2);
  if (
    path === "rain.intensity" ||
    path === "rain.distance" ||
    (unit && unit !== "weight")
  )
    return formatParameterValue(path, value);
  return quantity(value, "%");
}

const { distance, rate } = PARAMS.thunder;
const RATE_MAX = rate.max;

/** Thunder rate slider: position 0..1 maps to rate = max·p², so low rates keep fine control. */
export function rateToPosition(value: number) {
  return Math.sqrt(Math.min(RATE_MAX, Math.max(0, value)) / RATE_MAX);
}
export function positionToRate(position: number) {
  const p = Math.min(1, Math.max(0, position));
  const raw = RATE_MAX * p * p;
  const grid = raw < 2 ? 0.1 : raw < 12 ? 0.5 : 1;
  return Math.min(RATE_MAX, Number((Math.round(raw / grid) * grid).toFixed(1)));
}
/** The next snapped rate up (dir > 0) or down, for a keyboard step that the snap would swallow. */
export function nextRate(value: number, dir: number) {
  const up = dir > 0;
  const grid = (up ? value < 2 : value <= 2)
    ? 0.1
    : (up ? value < 12 : value <= 12)
      ? 0.5
      : 1;
  return Math.min(
    RATE_MAX,
    Math.max(0, Number((value + (up ? grid : -grid)).toFixed(1))),
  );
}
/** Resolution of the thunder rate slider. */
export const RATE_STEPS = 1000;
const LOG_SPAN = Math.log(distance.max / distance.min);

/** Resolution of the thunder range slider. */
export const RANGE_STEPS = 1000;
/** Smallest handle gap in steps: the 2.28x minimum range ratio, rounded up. */
export const RANGE_MIN_GAP = 137;

/** Clamp supported range-slider keyboard jumps to the selected thumb's allowed interval. */
export function clampRangeKey(
  positions: [number, number],
  thumb: 0 | 1,
  key: string,
  shift: boolean,
): [number, number] | null {
  let delta: number;
  if (key === "Home") delta = -Infinity;
  else if (key === "End") delta = Infinity;
  else if (
    key === "PageUp" ||
    (shift && (key === "ArrowRight" || key === "ArrowUp"))
  )
    delta = 10;
  else if (
    key === "PageDown" ||
    (shift && (key === "ArrowLeft" || key === "ArrowDown"))
  )
    delta = -10;
  else return null;

  const [near, far] = positions;
  const min = thumb === 0 ? 0 : near + RANGE_MIN_GAP;
  const max = thumb === 0 ? far - RANGE_MIN_GAP : RANGE_STEPS;
  const next = Math.min(max, Math.max(min, positions[thumb] + delta));
  return thumb === 0 ? [next, far] : [near, next];
}

/** Slider position (0..RANGE_STEPS) of a distance on the log scale over the distance range. */
export function kmToPosition(km: number) {
  const clamped = Math.min(distance.max, Math.max(distance.min, km));
  return Math.round(
    (RANGE_STEPS * Math.log(clamped / distance.min)) / LOG_SPAN,
  );
}

export function positionToKm(position: number) {
  return distance.min * Math.exp((position / RANGE_STEPS) * LOG_SPAN);
}

/** Handle positions for the thunder distance and spread. */
export function thunderRangePositions(centreKm: number, spread: number) {
  const { nearKm, farKm } = thunderRangeKm(centreKm, spread);
  return [kmToPosition(nearKm), kmToPosition(farKm)] as [number, number];
}

/**
 * Scene values for handles dragged to these positions. With the current values, a handle
 * left where it was keeps its true (possibly beyond 0.1 to 40 km) end, so a no-op drag changes nothing.
 */
export function thunderFromPositions(
  near: number,
  far: number,
  current?: { distance: number; spread: number },
) {
  if (!current)
    return thunderParamsFromRange(positionToKm(near), positionToKm(far));
  const [p0, p1] = thunderRangePositions(current.distance, current.spread);
  if (near === p0 && far === p1) return current;
  const true_ = thunderRangeKm(current.distance, current.spread, false);
  return thunderParamsFromRange(
    near === p0 ? true_.nearKm : positionToKm(near),
    far === p1 ? true_.farKm : positionToKm(far),
    false,
  );
}

export function formatKm(km: number) {
  if (km < 1) return `${Number(km.toFixed(2))}`;
  return km < 10 ? `${Number(km.toFixed(1))}` : `${Math.round(km)}`;
}

export function thunderRangeText(centreKm: number, spread: number) {
  const { nearKm, farKm } = thunderRangeKm(centreKm, spread);
  return `90% of strikes between ${formatKm(nearKm)} and ${formatKm(farKm)} km · centre ${formatKm(centreKm)} km`;
}
