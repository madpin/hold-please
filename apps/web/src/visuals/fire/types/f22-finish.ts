import { program, target } from "../flame";
import { FireStep } from "../governor";
import type { CreatePass } from "../types";

// F22 draws the room and fuel together. Bloom and grade can sample that texture directly.
export const cabinFinish: CreatePass = (gl, sources) => {
  const finish = program(
    gl,
    sources.vertex,
    sources.finish.replace("// DIM", sources.dim),
  );
  const levels: ReturnType<typeof target>[] = [];
  let black: ReturnType<typeof target> | undefined;
  let karis: ReturnType<typeof program> | undefined;
  let bloom: ReturnType<typeof program> | undefined;
  function sample(
    shader: typeof finish,
    name: string,
    unit: number,
    texture: WebGLTexture,
  ) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(shader.loc(name), unit);
  }
  return {
    draw(frame) {
      const room = frame.textures.get("room");
      if (!room || !finish.use()) return;
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      let count = 0;
      if (frame.tier === 2 && frame.qualityStep < FireStep.Lighting) {
        karis ??= program(
          gl,
          sources.vertex,
          sources["fire-composite"].replace(
            "#version 300 es",
            "#version 300 es\n#define KARIS",
          ),
        );
        bloom ??= program(gl, sources.vertex, sources.bloom);
        if (karis.use() && bloom.use()) {
          count = 3;
          for (let i = 0; i < count; i++) {
            const shader = i ? bloom : karis;
            shader.use();
            levels[i] ??= target(gl);
            const level = levels[i];
            level.bind(frame.width / 4 ** (i + 1), frame.height / 4 ** (i + 1));
            sample(shader, "scene", 0, i ? levels[i - 1].texture : room);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }
        }
      }
      if (count === 2 && !black) {
        black = target(gl);
        black.bind(1, 1);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      finish.use();
      sample(finish, "scene", 0, room);
      for (let i = 0; i < 3; i++) {
        if (i < count) sample(finish, `glow${i}`, i + 1, levels[i].texture);
        else if (count && black)
          sample(finish, `glow${i}`, i + 1, black.texture);
      }
      gl.uniform1i(finish.loc("bloomEnabled"), Number(count > 0));
      gl.uniform1f(finish.loc("dim"), frame.dim);
      gl.uniform1f(finish.loc("grain"), frame.tier === 1 ? 0.005 : 0.012);
      gl.uniform1f(finish.loc("frame"), Math.floor(frame.phase * 24) % 61);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      frame.presented = true;
    },
    destroy() {
      finish.destroy();
      karis?.destroy();
      bloom?.destroy();
      black?.destroy();
      for (const level of levels) level.destroy();
    },
  };
};
