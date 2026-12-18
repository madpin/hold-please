// CSS approximations of each preset's WebGL frame, shown before the canvas fades in and at tier 0.
const frames: Record<string, string> = {
  "drizzle-leaves":
    "radial-gradient(ellipse at 0% 0%, #1f3a1acc, transparent 30%), linear-gradient(#8f979c, #c9cdca 62%, #6f8466 66%, #34492c)",
  "tin-roof-night":
    "radial-gradient(circle at 30% 18%, #cfdcf244, transparent 22%), linear-gradient(#05080f, #101828 55%, #06080c 62%, #030304)",
  "window-storm":
    "radial-gradient(ellipse 42% 52% at 36% 46%, #252833, #16181e 96%, transparent 100%), linear-gradient(90deg, #2c1e15, #0d0b0b 60%)",
  "distant-thunderstorm":
    "linear-gradient(#05070d, #141b2b 40%, #2b2d38 70%, #6b4a35 79%, #0a0b0f 80%, #040506)",
  "tent-downpour":
    "radial-gradient(ellipse at 22% 30%, #f6b25d55, transparent 40%), linear-gradient(90deg, #4a3826, #1d1b22 42%, #1d1b22 58%, #4a3826)",
  "car-rain":
    "linear-gradient(#0a0e18, #1a2030 50%, #3a2a24 57%, #08090c 60%, #030405)",
  "forest-after-rain":
    "radial-gradient(ellipse at 18% 0%, #e8e2c055, transparent 55%), linear-gradient(#a9b4a2, #7f9282 45%, #1d3326 70%, #0b140e)",
  "city-street-night":
    "linear-gradient(#0a1020, #1b2438 45%, #3a2a2e 58%, #06080c 60%, #0b0d14)",
  "porch-summer-storm":
    "radial-gradient(circle at 20% 12%, #ffc47755, transparent 25%), linear-gradient(#141c26, #2a333d 55%, #0a0d0e 62%, #050606)",
};
/** Background for a preset, or undefined for custom scenes so callers keep their own sky. */
export function backdropCss(preset: string) {
  return Object.hasOwn(frames, preset) ? frames[preset] : undefined;
}
