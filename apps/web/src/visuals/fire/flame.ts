// Flame, smoke and hearth finish pass factories.
import { createComposite } from "./composite";
import { program, target } from "./gpu";
import type { CreatePass, Pass, RGB } from "./types";

const stops: readonly RGB[] = [
  [0.018, 0.0007, 0.0002],
  [0.15, 0.009, 0.001],
  [0.51, 0.077, 0.004],
  [0.85, 0.275, 0.019],
  [1, 0.665, 0.215],
];
export function flameRamp(temperature: number): RGB {
  const x = Math.max(0, Math.min(1, temperature)) * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const a = stops[i],
    b = stops[i + 1],
    f = x - i;
  return [
    a[0] + f * (b[0] - a[0]),
    a[1] + f * (b[1] - a[1]),
    a[2] + f * (b[2] - a[2]),
  ];
}
const radianceRamp = new Float32Array(
  stops.flatMap((_, i) =>
    flameRamp(i / (stops.length - 1)).map((channel) => 2.65 * channel),
  ),
);
const tintColours = {
  natural: [1, 0.47, 0.09],
  amber: [1, 0.32, 0.018],
  rose: [1, 0.15, 0.28],
  violet: [0.52, 0.09, 1],
  green: [0.12, 0.91, 0.34],
  blue: [0.12, 0.39, 1],
} as const;

function layer(name: "flame" | "smoke"): CreatePass {
  return (gl, sources) => {
    const shader = program(gl, sources.vertex, sources[name]);
    const image = target(gl);
    return {
      draw(frame) {
        if (!shader.use()) return;
        const u = frame.uniforms;
        const width = gl.drawingBufferWidth,
          height = gl.drawingBufferHeight;
        const scale = name === "smoke" && frame.tier === 1 ? 0.25 : 0.5;
        image.bind(
          Math.max(1, Math.round(width * scale)),
          Math.max(1, Math.round(height * scale)),
        );
        gl.disable(gl.BLEND);
        const unit = Math.min(width, height);
        const bedWidth =
          Math.min(
            0.25 + 0.2 * u.fire.size,
            (width / unit) *
              (0.92 *
                Math.min(frame.housing.light[0], 1 - frame.housing.light[0]) +
                0.03),
          ) *
          (0.86 + 0.12 * u.flameScale);
        const reach =
          (0.11 + 0.235 * u.flameScale) *
          (0.68 + 0.58 * u.fire.size) *
          (1 - 0.6 * u.fuel.coal);
        const seed = ((frame.seed >>> 0) % 4093) / 31;
        const time = (frame.time % 1000) * (frame.reducedMotion ? 0.35 : 1);
        gl.uniform2f(shader.loc("screen"), width / unit, height / unit);
        gl.uniform2f(
          shader.loc("origin"),
          frame.housing.light[0],
          frame.housing.light[1],
        );
        gl.uniform2f(shader.loc("extent"), bedWidth, reach);
        gl.uniform1i(
          shader.loc("full"),
          Number(frame.tier === 2 && !frame.reducedMotion),
        );
        gl.uniform1f(shader.loc("time"), time);
        gl.uniform1f(shader.loc("seed"), seed);
        gl.uniform1f(shader.loc("burn"), u.burn);
        gl.uniform1f(shader.loc("gust"), u.gust);
        if (name === "flame") {
          const phase = 2 * Math.PI * time * u.flickerHz + seed;
          gl.uniform1f(
            shader.loc("flicker"),
            1 + 0.035 * Math.sin(phase) + 0.022 * Math.sin(phase * 1.73 + 0.7),
          );
          gl.uniform1f(shader.loc("glow"), u.look.glow);
          gl.uniform3f(
            shader.loc("fuel"),
            u.fuel.gas,
            u.fuel.coal,
            u.fuel.electric,
          );
          gl.uniform3f(
            shader.loc("tint"),
            ...(tintColours[u.look.tint] as RGB),
          );
          gl.uniform3fv(shader.loc("ramp[0]"), radianceRamp);
        } else {
          gl.uniform1f(shader.loc("amount"), u.smoke);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        frame.textures.set(name, image.texture);
      },
      destroy() {
        shader.destroy();
        image.destroy();
      },
    };
  };
}
export const passes: Partial<Record<Pass, CreatePass>> = {
  flame: layer("flame"),
  smoke: layer("smoke"),
  "fire-composite": createComposite,
};
