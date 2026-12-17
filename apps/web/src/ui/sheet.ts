// Mobile sheet heights and velocity-projected snap selection.
export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export function heights(viewport: number) {
  const full = Math.max(0, viewport);
  const peek = Math.min(146, full);
  return [peek, clamp(full * 0.57, peek, full), full];
}

export function resolveSnap(
  height: number,
  velocity: number,
  viewport: number,
) {
  const stops = heights(viewport);
  const projected = height + clamp(velocity, -3, 3) * 170;
  return stops.reduce(
    (best, stop, i) =>
      Math.abs(stop - projected) < Math.abs(stops[best] - projected) ? i : best,
    0,
  );
}
