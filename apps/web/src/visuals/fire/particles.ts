// Instanced ember and spark trajectories and event births.

import type { Tier } from "../quality";
import type { TimedFireEvent } from "./events";
import { program, target } from "./flame";
import { FireStep } from "./governor";
import type { CreatePass, Pass } from "./types";

export function particleCounts(tier: Tier, reduced: boolean) {
  if (!tier) return { embers: 0, sparks: 0 };
  if (reduced) return { embers: 40, sparks: 0 };
  return tier === 1
    ? { embers: 60, sparks: 120 }
    : { embers: 200, sparks: 400 };
}

function hash(seed: number) {
  let bits = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
  bits = Math.imul(bits ^ (bits >>> 15), 0x735a2d97);
  return ((bits ^ (bits >>> 15)) >>> 0) / 4294967296;
}

function motionSeed(seed: number) {
  return [hash(seed), hash(seed + 1), hash(seed + 2), hash(seed + 3)] as const;
}

export function particlePosition(
  kind: "spark" | "ember",
  seed: number,
  birth: number,
  time: number,
  burn: number,
  gust: number,
) {
  const t = Math.max(0, time - birth);
  const [a, b, c, d] = motionSeed(seed);
  const lift = (0.078 + 0.15 * b * b) * (0.7 + 0.6 * burn);
  const drag = (1 - Math.exp(-1.6 * t)) / 1.6;
  if (kind === "spark")
    return [
      (a - 0.46) * (0.25 + 0.49 * c) * drag + 0.016 * gust * t,
      (lift * 2.7 + 0.05) * t - 0.18 * t * t,
    ];
  function curl(x: number, y: number) {
    const second = Math.cos(1.3 * y + x);
    return [
      Math.cos(y) * Math.sin(x) + 0.39 * second,
      -Math.cos(x) * Math.sin(y) - 0.3 * second,
    ];
  }
  const [x, y] = curl(6.28 * c, 6.28 * d);
  const [nx, ny] = curl(6.28 * c + 0.7 * t, 6.28 * d + 1.8 * t);
  return [
    (a - 0.46) * 0.23 * drag + (0.016 + gust * 0.032) * t + 0.021 * (nx - x),
    lift * (t - 0.55 * drag) + 0.021 * (ny - y),
  ];
}

interface Birth {
  seed: number;
  at: number;
  x: number;
  amp: number;
}

export function particleBirths(event: TimedFireEvent): Birth[] {
  const amp = Math.max(0, Math.min(1, event.amp));
  const amount = {
    tick: amp > 0.08 ? 1 + Math.floor(5 * amp) : 0,
    pop: 10 + Math.floor(30 * amp),
    collapse: 12 + Math.floor(18 * amp),
    thump: 4 + Math.floor(11 * amp),
    poker: 4 + Math.floor(14 * amp),
    log: 3 + Math.floor(9 * amp),
    ignite: 3,
    flare: 2,
    gust: 0,
    sizzle: 0,
    relay: 0,
  }[event.kind];
  return Array.from({ length: amount }, (_, i) => {
    const seed = Math.imul(event.frame, 0x9e3779b1) + i * 8;
    return {
      seed,
      at: event.at + (i ? hash(seed + 4) * 0.075 : 0),
      x: event.x + (hash(seed + 5) - 0.5) * 0.08,
      amp: (0.4 + 0.6 * amp) * (i < 3 ? 1 : 0.65),
    };
  });
}

const createParticles: CreatePass = (gl, sources) => {
  const fragment = sources.particles;
  const shader = program(
    gl,
    fragment.replace(
      "#version 300 es",
      "#version 300 es\n#define PARTICLE_VERTEX",
    ),
    fragment,
  );
  const output = target(gl);
  const ambient = gl.createBuffer();
  const events = gl.createBuffer();
  const vao = gl.createVertexArray();
  const corners = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  let priorSeed: number | undefined;
  let previousTime = -Infinity;
  let active: Birth[] = [];
  const seen = new Map<string, number>();
  function instances(buffer: WebGLBuffer | null, base = 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, 32, base * 32 + i * 16);
      gl.vertexAttribDivisor(i + 1, 1);
    }
  }
  return {
    draw(frame) {
      const { time, phase, seed, uniforms, reduction } = frame;
      const pool = particleCounts(frame.tier, reduction === 1);
      const factor = frame.qualityStep >= FireStep.Particles ? 0.5 : 1;
      const embers = Math.ceil(pool.embers * factor);
      const sparks = Math.ceil(pool.sparks * factor);
      if (time < previousTime) {
        active = [];
        seen.clear();
      }
      previousTime = time;
      for (const [key, until] of seen) if (until < time) seen.delete(key);
      // The longest reduced-motion burst lives just over three seconds.
      active = active.filter((b) => b.at + 3.2 >= time);
      for (const e of frame.events) {
        const key = `${e.kind}/${e.frame}`;
        if (e.at + 3.3 < time || seen.has(key)) continue;
        seen.set(key, e.at + 3.3);
        active.push(...particleBirths(e));
      }
      active = sparks ? active.slice(-sparks) : [];
      if (!shader.use()) return;
      const w = frame.width,
        h = frame.height;
      output.bind(w, h);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindVertexArray(vao);
      if (seed !== priorSeed) {
        const data = new Float32Array(600 * 8);
        for (let i = 0; i < 600; i++) {
          const s = Math.imul(i + 1, 0x9e3779b1) ^ seed;
          data.set(
            [
              ...motionSeed(s),
              hash(s + 4) * 16,
              hash(s + 5) * 2 - 1,
              0.38 + 0.62 * hash(s + 6),
              hash(s + 7),
            ],
            i * 8,
          );
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, ambient);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        priorSeed = seed;
      }
      const loc = shader.loc;
      const localTime = ((phase % 16) + 16) % 16;
      gl.uniform1f(loc("localTime"), localTime);
      gl.uniform1f(loc("burn"), uniforms.burn);
      gl.uniform1f(loc("projection"), uniforms.projection);
      gl.uniform1f(loc("size"), uniforms.fire.size);
      gl.uniform1f(loc("gust"), uniforms.gust);
      gl.uniform2f(loc("viewport"), w, h);
      gl.uniform2f(
        loc("source"),
        frame.housing.light[0],
        frame.housing.light[1],
      );
      gl.uniform1f(loc("reduced"), reduction);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      instances(ambient);
      gl.uniform1i(loc("burst"), 0);
      gl.uniform1i(loc("spark"), 0);
      gl.uniform1f(
        loc("activity"),
        uniforms.wood * uniforms.look.sparks * Math.sqrt(uniforms.burn),
      );
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, embers);
      instances(ambient, 200);
      gl.uniform1i(loc("spark"), 1);
      gl.uniform1f(loc("activity"), uniforms.sparks * uniforms.burn);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sparks - active.length);
      if (active.length) {
        const data = new Float32Array(active.length * 8);
        for (const [i, b] of active.entries()) {
          data.set(
            [...motionSeed(b.seed), localTime + (b.at - time), b.x, b.amp, 0],
            i * 8,
          );
        }
        instances(events);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        gl.uniform1i(loc("burst"), 1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, active.length);
      }
      gl.disable(gl.BLEND);
      gl.bindVertexArray(null);
      frame.textures.set("particles", output.texture);
    },
    destroy() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(corners);
      gl.deleteBuffer(ambient);
      gl.deleteBuffer(events);
      shader.destroy();
      output.destroy();
    },
  };
};
export const passes: Partial<Record<Pass, CreatePass>> = {
  particles: createParticles,
};
