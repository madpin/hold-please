// Flame, smoke and composite passes and their WebGL resources.

import { calm } from "./appearance";
import { FireStep } from "./governor";
import { flameLight } from "./rooms/living";
import type { CreatePass, Pass, RGB } from "./types";

export function program(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
) {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const handle = gl.createProgram();
  if (!handle) throw Error("Fire program allocation failed");
  const bindProgram = gl.useProgram.bind(gl, handle);
  const shaders = [vertex, fragment].map((source, i) => {
    const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
    if (!shader) throw Error("Fire shader allocation failed");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(handle, shader);
    return shader;
  });
  gl.linkProgram(handle);
  let ready = false;
  const locations = new Map<string, WebGLUniformLocation | null>();
  return {
    use() {
      if (!ready) {
        if (
          parallel &&
          !gl.getProgramParameter(handle, parallel.COMPLETION_STATUS_KHR)
        )
          return false;
        if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
          throw new Error(
            [
              gl.getProgramInfoLog(handle),
              ...shaders.map((s) => gl.getShaderInfoLog(s)),
            ].join("\n"),
          );
        }
        ready = true;
      }
      bindProgram();
      return true;
    },
    loc(name: string) {
      if (!locations.has(name))
        locations.set(name, gl.getUniformLocation(handle, name));
      return locations.get(name) ?? null;
    },
    destroy() {
      gl.deleteProgram(handle);
      for (const shader of shaders) gl.deleteShader(shader);
    },
  };
}

export function target(gl: WebGL2RenderingContext) {
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  if (!texture || !framebuffer) throw Error("Fire target allocation failed");
  let width = 0,
    height = 0;
  return {
    texture,
    bind(w: number, h: number) {
      w = Math.max(1, Math.floor(w));
      h = Math.max(1, Math.floor(h));
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      if (width !== w || height !== h) {
        width = w;
        height = h;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          w,
          h,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null,
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          texture,
          0,
        );
        if (
          gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
        )
          throw Error("Fire target is incomplete");
      }
      gl.viewport(0, 0, w, h);
    },
    destroy() {
      gl.deleteFramebuffer(framebuffer);
      gl.deleteTexture(texture);
    },
  };
}

const createComposite: CreatePass = (gl, sources) => {
  const compose = program(gl, sources.vertex, sources["fire-composite"]);
  const finish = program(
    gl,
    sources.vertex,
    sources.finish.replace("// DIM", sources.dim),
  );
  const scene = target(gl),
    empty = target(gl);
  empty.bind(1, 1);
  const levels = Array.from({ length: 3 }, () => target(gl));
  let surround: ReturnType<typeof program> | undefined;
  let wall: ReturnType<typeof target> | undefined;
  let wallGeometry = "";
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
      const w = frame.width,
        h = frame.height;
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      const { textures, uniforms } = frame;
      let room = textures.get("haze") ?? textures.get("room");
      const fallbackHearth = !room && frame.housing.surround === "hearth";
      let illumination = 1;
      if (!room) {
        surround ??= program(
          gl,
          sources.vertex,
          sources["fire-composite"].replace(
            "#version 300 es",
            "#version 300 es\n#define HEARTH",
          ),
        );
        wall ??= target(gl);
        const [x, y] = frame.housing.light;
        const key = [w, h, x, y].join(",");
        if (key !== wallGeometry) {
          if (!surround.use()) return;
          wall.bind(w / 2, h / 2);
          gl.uniform2f(surround.loc("dimensions"), w, h);
          gl.uniform2f(surround.loc("lightPos"), x, y);
          triangle();
          wallGeometry = key;
        }
        room = wall.texture;
        const phase =
          frame.phase * uniforms.flickerHz * 2 * Math.PI +
          ((frame.seed >>> 0) % 4093) / 31;
        illumination =
          (0.66 + 0.66 * uniforms.burn) *
          (1 +
            0.035 * Math.sin(phase) * (1 - frame.reduction) +
            0.022 * Math.sin(phase * 1.73 + 0.7) * (1 - frame.reduction));
      }
      if (!compose.use()) return;
      scene.bind(w, h);
      gl.uniform1f(compose.loc("illumination"), illumination);
      gl.uniform1i(compose.loc("fallbackHearth"), Number(fallbackHearth));
      const recessed = !fallbackHearth && frame.housing.surround === "hearth";
      gl.uniform1f(
        compose.loc("hearthScale"),
        recessed ? uniforms.projection : 0,
      );
      if (fallbackHearth || recessed) {
        const [x, y] = frame.housing.light;
        gl.uniform2f(compose.loc("lightPos"), x, y);
        gl.uniform2f(compose.loc("dimensions"), w, h);
        gl.uniform1f(
          compose.loc("bedSpan"),
          (recessed ? 0.75 * uniforms.projection : 1) *
            Math.min(
              0.25 + 0.21 * uniforms.fire.size,
              (w / Math.min(w, h)) * (0.92 * Math.min(x, 1 - x) + 0.03),
            ),
        );
      }
      sample(compose, "room", 0, room);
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
      if (frame.window) textures.set("fire-composite", scene.texture);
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
            levels[i].bind(w / 4 ** (i + 1), h / 4 ** (i + 1));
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
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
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
      gl.uniform1f(finish.loc("dim"), frame.dim);
      gl.uniform1f(finish.loc("grain"), frame.tier === 1 ? 0.005 : 0.012);
      gl.uniform1f(finish.loc("frame"), Math.floor(frame.phase * 24) % 61);
      triangle();
      frame.presented = true;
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
        surround,
        wall,
      ])
        resource?.destroy();
    },
  };
};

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
        const width = frame.width,
          height = frame.height;
        const scale =
          name === "flame" && frame.qualityStep >= FireStep.FlameDetail
            ? 0.375
            : name === "flame" && frame.tier === 2
              ? 1
              : name === "smoke" && frame.tier === 1
                ? 0.25
                : 0.5;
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
        const time = frame.phase;
        gl.uniform2f(shader.loc("screen"), width / unit, height / unit);
        gl.uniform2f(
          shader.loc("origin"),
          frame.housing.light[0],
          frame.housing.light[1],
        );
        gl.uniform2f(
          shader.loc("extent"),
          bedWidth * u.projection * 0.75,
          reach * u.projection * (0.3 + 0.6 * Math.sqrt(u.burn)),
        );
        gl.uniform1i(shader.loc("full"), Number(frame.tier === 2));
        gl.uniform1f(shader.loc("time"), time);
        gl.uniform1f(shader.loc("seed"), seed);
        gl.uniform1f(shader.loc("burn"), u.burn);
        gl.uniform1f(shader.loc("gust"), u.gust);
        if (name === "flame") {
          const light = flameLight(
            frame.housing.light,
            frame.phase,
            frame.seed,
            u.flickerHz,
          );
          gl.uniform1f(
            shader.loc("flicker"),
            calm(light.flicker, 1, frame.reduction),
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
