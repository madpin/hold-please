import { program, target } from "../flame";
import { FireStep } from "../governor";
import type { CreatePass, Room } from "../types";

const variants = {
  stove: "stove",
  gas: "flame-gas",
  coal: "coal",
} as const;

// Recover the frozen door control from the shared stove enclosure curve.
export function stoveDoor(enclosure: number) {
  return Math.min(1, Math.max(0, (1 - enclosure) / 0.4));
}

export function createCabin(variant?: keyof typeof variants): CreatePass {
  return (gl, sources) => {
    const source = variant
      ? sources.cabin.replace("// SURROUND", sources[variants[variant]])
      : sources.cabin;
    const shader = program(gl, sources.vertex, source);
    const output = target(gl);
    const liteScale = variant
      ? { stove: 0.4, gas: 0.4, coal: 0.36 }[variant]
      : 0.5;
    return {
      draw(frame) {
        // Keep the existing hearth surround when this room has no housing override.
        if (!variant && frame.housing.surround === "hearth") return;
        if (!shader.use()) return;
        const { uniforms: u, housing } = frame;
        const aspect = frame.width / frame.height;
        const scale = Math.min(
          2.2,
          Math.max(0.48, (housing.camera[2] / u.fire.distance) ** 0.52),
        );
        const fullScale = variant ? 0.64 : 0.8;
        const resolution =
          frame.qualityStep >= FireStep.FlameDetail && variant
            ? liteScale * 0.75
            : frame.tier === 1
              ? liteScale
              : fullScale;
        output.bind(frame.width * resolution, frame.height * resolution);
        gl.disable(gl.BLEND);
        gl.uniform1f(shader.loc("aspect"), aspect);
        gl.uniform1f(shader.loc("zoom"), scale * Math.min(1, aspect / 1.08));
        const portrait = Math.min(1, Math.max(0, (1.08 - aspect) / 0.23));
        gl.uniform2f(
          shader.loc("anchor"),
          housing.light[0] + (0.48 - housing.light[0]) * portrait,
          housing.light[1],
        );
        gl.uniform1f(shader.loc("phase"), frame.phase);
        gl.uniform1f(shader.loc("seed"), (frame.seed >>> 0) % 4093);
        gl.uniform1f(shader.loc("reduced"), frame.reduction);
        gl.uniform1f(shader.loc("burn"), u.burn);
        gl.uniform1f(shader.loc("heat"), u.heat * (0.65 + 0.35 * u.look.glow));
        gl.uniform1f(shader.loc("door"), stoveDoor(u.enclosure));
        gl.uniform1f(
          shader.loc("flameSize"),
          (0.78 + 0.5 * u.fire.size) * (0.4 + 0.6 * u.mass),
        );
        gl.uniform1f(shader.loc("smoke"), u.smoke);
        gl.uniform1f(
          shader.loc("sparks"),
          frame.tier === 2 && frame.qualityStep < FireStep.Particles
            ? u.sparks * (1 - frame.reduction)
            : 0,
        );
        gl.uniform1f(
          shader.loc("haze"),
          frame.tier === 2 && frame.qualityStep < FireStep.Atmosphere
            ? u.look.haze * (1 - frame.reduction)
            : 0,
        );
        if (variant === "coal") gl.uniform1f(shader.loc("gust"), u.gust);
        gl.uniform1i(shader.loc("detail"), Number(frame.tier === 2));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        frame.textures.set("room", output.texture);
      },
      destroy() {
        shader.destroy();
        output.destroy();
      },
    };
  };
}

export default {
  layers: ["log wall", "window", "floor", "rug", "armchair"],
  reflectance: [0.24, 0.14, 0.08],
  create: createCabin(),
} satisfies Room;
