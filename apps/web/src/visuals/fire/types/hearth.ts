// hearth housing: composition, camera, light and pass list.
import { program, target } from "../flame";
import type { CreatePass, Housing } from "../types";
export function hearthScale(distance: number) {
  return Math.min(2.7, Math.max(0.39, (2.5 / distance) ** 0.64));
}
const haze: CreatePass = (gl, sources) => {
  const shader = program(gl, sources.vertex, sources.haze);
  const output = target(gl);
  return {
    draw(frame) {
      frame.textures.delete("haze");
      const room = frame.textures.get("room");
      if (!room || frame.tier !== 2 || frame.reduction === 1 || !shader.use())
        return;
      const w = frame.width,
        h = frame.height;
      output.bind(w / 2, h / 2);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, room);
      gl.uniform1i(shader.loc("room"), 0);
      gl.uniform2f(shader.loc("screen"), w, h);
      gl.uniform2f(
        shader.loc("origin"),
        frame.housing.light[0],
        frame.housing.light[1],
      );
      gl.uniform1f(shader.loc("scale"), frame.uniforms.projection);
      gl.uniform1f(shader.loc("heat"), frame.uniforms.heat);
      gl.uniform1f(shader.loc("motionWeight"), 1 - frame.reduction);
      gl.uniform1f(
        shader.loc("phase"),
        (frame.phase % 1000) + (frame.seed % 73),
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      frame.textures.set("haze", output.texture);
    },
    destroy() {
      shader.destroy();
      output.destroy();
    },
  };
};
export default {
  factories: { haze },
  camera: [0.33, 0.5, 2.5],
  light: [0.33, 0.35, 0.1],
  flame: "wood",
  bed: "logs",
  surround: "hearth",
  passes: [
    "room",
    "log",
    "flame",
    "smoke",
    "particles",
    "haze",
    "fire-composite",
  ],
} satisfies Housing;
