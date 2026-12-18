// Fire layer composition, bloom pyramid and filmic finish.
import { program, target } from "./gpu";
import type { CreatePass } from "./types";

export const createComposite: CreatePass = (gl, sources) => {
  const compose = program(gl, sources.vertex, sources["fire-composite"]);
  const finish = program(gl, sources.vertex, sources.finish);
  const scene = target(gl),
    empty = target(gl);
  empty.bind(1, 1);
  const levels = Array.from({ length: 3 }, () => target(gl));
  let karis: ReturnType<typeof program> | undefined;
  let bloom: ReturnType<typeof program> | undefined;
  function sample(
    pass: ReturnType<typeof program>,
    name: string,
    unit: number,
    texture: WebGLTexture,
  ) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(pass.loc(name), unit);
  }
  const triangle = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  return {
    draw(frame) {
      const w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight;
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      if (!compose.use()) return;
      scene.bind(w, h);
      const { textures, uniforms } = frame;
      const room = textures.get("haze") ?? textures.get("room");
      gl.uniform1i(compose.loc("hasRoom"), Number(!!room));
      gl.uniform2f(compose.loc("dimensions"), w, h);
      gl.uniform2f(
        compose.loc("lightPos"),
        frame.housing.light[0],
        frame.housing.light[1],
      );
      gl.uniform1f(compose.loc("illumination"), 0.6 + 0.95 * uniforms.burn);
      sample(compose, "room", 0, room ?? empty.texture);
      for (const [i, name] of (
        ["log", "flame", "smoke", "particles"] as const
      ).entries()) {
        sample(
          compose,
          name === "log" ? "logs" : name,
          i + 1,
          textures.get(name) ?? empty.texture,
        );
      }
      triangle();
      let count = 0;
      if (frame.tier === 2) {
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
          count = frame.reducedMotion ? 2 : 3;
          for (let i = 0; i < count; i++) {
            const shader = i ? bloom : karis;
            shader.use();
            levels[i].bind(w / 2 ** (i + 1), h / 2 ** (i + 1));
            sample(
              shader,
              "scene",
              0,
              i ? levels[i - 1].texture : scene.texture,
            );
            triangle();
          }
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      if (!finish.use()) return;
      sample(finish, "scene", 0, scene.texture);
      for (let i = 0; i < 3; i++)
        sample(
          finish,
          `glow${i}`,
          i + 1,
          i < count ? levels[i].texture : empty.texture,
        );
      gl.uniform1i(finish.loc("bloomEnabled"), Number(count > 0));
      gl.uniform1f(finish.loc("grain"), frame.tier === 1 ? 0.005 : 0.012);
      gl.uniform1f(
        finish.loc("frame"),
        Math.floor(frame.time * (frame.reducedMotion ? 4 : 24)) % 61,
      );
      triangle();
    },
    destroy() {
      for (const resource of [
        scene,
        empty,
        ...levels,
        compose,
        finish,
        karis,
        bloom,
      ])
        resource?.destroy();
    },
  };
};
