// Mobile sheet heights and velocity-projected snap selection.
export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

// Peek fits title, transport and the layer strip (or the scene cards without
// one); half adds the controls.
export const PEEK_MIN = 316;
export function heights(viewport: number) {
  const full = Math.max(0, Math.round(viewport));
  const peek = Math.min(Math.max(PEEK_MIN, Math.round(full * 0.35)), full);
  return [peek, clamp(Math.round(full * 0.62), peek, full), full];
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
