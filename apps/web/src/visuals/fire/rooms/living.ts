// Living-room lighting and offscreen pass.

import { calm } from "../appearance";
import { FireStep } from "../governor";
import type { CreatePass, RGB, Room } from "../types";

function signedHash(index: number, seed: number) {
  let bits = Math.imul(index ^ seed, 0x45d9f3b);
  bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
  return ((bits ^ (bits >>> 16)) >>> 0) / 0x80000000 - 1;
}

export function flameLight(
  origin: RGB,
  time: number,
  seed: number,
  hz: number,
) {
  const steps = Math.max(1, Math.round(1000 * hz));
  const phase = (time / 1000) * steps;
  const step = Math.floor(phase);
  const t = phase - step;
  const i = ((step % steps) + steps) % steps;
  const next = (i + 1) % steps;
  const blend = t * t * (3 - 2 * t);
  function wobble(channel: number) {
    const a = signedHash(i, seed ^ channel);
    return a + (signedHash(next, seed ^ channel) - a) * blend;
  }
  return {
    x: origin[0] + 0.013 * wobble(731),
    y: origin[1] + 0.019 * wobble(401),
    flicker: 1 + 0.23 * wobble(919),
  };
}

export function wallLuminance(burn: number, heat: number, glow: number) {
  return (0.75 * burn + 0.25 * heat) * (0.5 + glow);
}

export function falloff(distance: number, radius: number) {
  return 1 / (1 + (distance / radius) ** 2);
}

const create: CreatePass = (gl, sources) => {
  const program = gl.createProgram();
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  for (const [type, source] of [
    [gl.VERTEX_SHADER, sources.vertex],
    [gl.FRAGMENT_SHADER, sources.room],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw Error("Room shader allocation failed");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  const bindProgram = gl.useProgram.bind(gl, program);
  const texture = gl.createTexture();
  const fb = gl.createFramebuffer();
  const names = [
    "aspect",
    "camera",
    "origin",
    "light",
    "power",
    "radius",
    "seed",
    "surround",
    "shadows",
    "windowOpen",
    "wetWindow",
  ] as const;
  let locations:
    | Record<(typeof names)[number], WebGLUniformLocation | null>
    | undefined;
  let width = 0,
    height = 0;
  return {
    draw(frame) {
      if (!locations) {
        if (
          parallel &&
          !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)
        )
          return;
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
          throw Error(gl.getProgramInfoLog(program) ?? "Room link failed");
        locations = Object.fromEntries(
          names.map((name) => [name, gl.getUniformLocation(program, name)]),
        ) as NonNullable<typeof locations>;
      }
      const w = Math.max(1, Math.round(frame.width / 2));
      const h = Math.max(1, Math.round(frame.height / 2));
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      if (width !== w || height !== h) {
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
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
        for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
          gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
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
          throw Error("Room target is incomplete");
        width = w;
        height = h;
      }
      const { housing, uniforms } = frame;
      const light = flameLight(
        housing.light,
        frame.phase,
        frame.seed,
        uniforms.flickerHz,
      );
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      bindProgram();
      gl.uniform1f(locations.aspect, frame.width / frame.height);
      gl.uniform3f(
        locations.camera,
        housing.camera[0],
        housing.camera[1],
        housing.camera[2] / uniforms.projection,
      );
      gl.uniform3f(locations.origin, ...housing.light);
      gl.uniform2f(
        locations.light,
        calm(light.x, housing.light[0], frame.reduction),
        calm(light.y, housing.light[1], frame.reduction),
      );
      gl.uniform1f(
        locations.power,
        wallLuminance(uniforms.burn, uniforms.heat, uniforms.look.glow) *
          calm(light.flicker, 1, frame.reduction),
      );
      const radius = 0.34;
      gl.uniform1f(locations.radius, radius);
      gl.uniform1f(locations.seed, (frame.seed >>> 0) % 8191);
      gl.uniform1i(locations.surround, Number(housing.surround === "hearth"));
      gl.uniform1i(
        locations.shadows,
        Number(frame.tier === 2 && frame.qualityStep < FireStep.Lighting),
      );
      gl.uniform1i(locations.wetWindow, Number(!!frame.window));
      gl.uniform1f(locations.windowOpen, uniforms.room.windowOpen);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      frame.textures.set("room", texture);
    },
    destroy() {
      gl.deleteFramebuffer(fb);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    },
  };
};
export default {
  layers: ["wall", "hearth", "atmosphere", "ledge"],
  reflectance: [0.2, 0.14, 0.1],
  create,
} satisfies Room;

// Pane coordinates in the room shader's back-wall plane.
export const livingPane = {
  center: [0.51, 0.23],
  half: [0.119, 0.181],
  skew: 0.075,
} as const;
