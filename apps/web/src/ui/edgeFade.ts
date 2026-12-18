// Scroll mask widths in CSS pixels.
export function edgeFade(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
) {
  const width = (distance: number) => Math.min(20, Math.max(0, distance));
  return {
    left: width(scrollLeft),
    right: width(scrollWidth - clientWidth - scrollLeft),
  };
}
