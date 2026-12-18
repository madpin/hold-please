// Single-line title sizing.
export function fitSize(
  textWidthAtMax: number,
  available: number,
  min: number,
  max: number,
) {
  return textWidthAtMax <= 0
    ? max
    : Math.max(min, Math.min(max, (max * available) / textWidthAtMax));
}
