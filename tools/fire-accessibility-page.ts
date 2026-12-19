/// <reference lib="dom" />

// Fixed-clock page harness for fire accessibility captures.

import { createFireScene } from "../apps/web/src/visuals/fire";
import {
  type LinearRGB,
  luminance,
} from "../apps/web/src/visuals/fire/flashSeries";
import {
  duration,
  sampleRate,
  type scenarios,
  stressInput,
} from "../apps/web/src/visuals/fire/flashSeries.fixture";
import { fromScene } from "../apps/web/src/visuals/params";
import { FIRE_PRESETS, MIX_PRESETS, splitMix } from "../packages/scene/src";

const stage = document.createElement("div");
stage.style.cssText = "position:fixed;inset:0;background:#15100f";
const canvas = document.createElement("canvas");
canvas.style.cssText = "display:block;width:100%;height:100%";
stage.append(canvas);
document.body.replaceChildren(stage);
const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
if (!gl) throw Error("WebGL2 unavailable");
const context = gl;
const programs = new Set<WebGLProgram>();
const createProgram = context.createProgram.bind(context);
context.createProgram = () => {
  const program = createProgram();
  if (program) programs.add(program);
  return program;
};

const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});
const info = gl.getExtension("WEBGL_debug_renderer_info");
export const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
let scene: ReturnType<typeof createFireScene>;
let time = 3;
let stamp = 0;
let bytes: Uint8Array;
const step = (ms: number) => {
  stamp += ms;
  (window as Window & { stepRain?(t: number): void }).stepRain?.(stamp);
};

export function mount(id: string, room?: "cabin", tier: 1 | 2 = 2) {
  scene?.destroy();
  programs.clear();
  time = 3;
  const preset = FIRE_PRESETS[id as keyof typeof FIRE_PRESETS];
  const mix = MIX_PRESETS[id as keyof typeof MIX_PRESETS];
  const split = mix && splitMix(mix);
  const input = preset?.layers[0].params ?? split?.layers.fire?.params;
  if (!input) throw Error(`Unknown preset ${id}`);
  const params = structuredClone(input);
  if (room) params.room.kind = room;
  scene = createFireScene(canvas, {
    params,
    clock: () => time,
    seed: 101,
    quality: tier,
  });
  if (split) scene.setWindow({ ...fromScene(split.base), flash: 1 });
  bytes = new Uint8Array(
    context.drawingBufferWidth * context.drawingBufferHeight * 4,
  );
}

export function warm() {
  // Finish links explicitly so the first capture includes lazily created bloom and window passes.
  for (let i = 0; i < 4; i++) {
    scene.resize();
    for (const program of programs)
      if (!context.getProgramParameter(program, context.LINK_STATUS))
        throw Error(
          context.getProgramInfoLog(program) ?? "Fire shader link failed",
        );
  }
  scene.resize();
}

function pixels() {
  context.readPixels(
    0,
    0,
    context.drawingBufferWidth,
    context.drawingBufferHeight,
    context.RGBA,
    context.UNSIGNED_BYTE,
    bytes,
  );
  return bytes;
}

function mean(): LinearRGB {
  const data = pixels();
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < data.length; i += 4) {
    r += linear[data[i]];
    g += linear[data[i + 1]];
    b += linear[data[i + 2]];
  }
  return [(r * 4) / data.length, (g * 4) / data.length, (b * 4) / data.length];
}

export function dim(value: number) {
  scene.setDim(value);
  for (let i = 0; i < 27; i++) step(1000 / 60);
  return luminance(mean());
}

export function signature() {
  scene.resize();
  return pixels().toBase64();
}

let loss: WEBGL_lose_context | null;
export async function lose() {
  programs.clear();
  loss = context.getExtension("WEBGL_lose_context");
  if (!loss) throw Error("WEBGL_lose_context unavailable");
  await new Promise<void>((resolve) => {
    canvas.addEventListener("webglcontextlost", () => resolve(), {
      once: true,
    });
    loss?.loseContext();
  });
  return canvas.style.visibility === "hidden" && context.isContextLost();
}

export async function restore() {
  await new Promise<void>((resolve) => {
    canvas.addEventListener("webglcontextrestored", () => resolve(), {
      once: true,
    });
    loss?.restoreContext();
  });
  warm();
  return canvas.style.visibility === "" && !context.isContextLost();
}

export function liveMotionStep() {
  scene.resize();
  let before = luminance(mean());
  let max = 0;
  for (let i = 0; i < 27; i++) {
    step(1000 / 60);
    const current = luminance(mean());
    max = Math.max(max, Math.abs(current - before));
    before = current;
  }
  return max;
}

export function series(
  scenario: (typeof scenarios)[number],
  start: number,
  count: number,
) {
  const values: LinearRGB[] = [];
  for (let i = start; i < Math.min(start + count, duration * sampleRate); i++) {
    const input = stressInput(i);
    time = input.time;
    if (input.fire && scenario !== "lightning") scene.event(input.fire, time);
    if (input.lightning && scenario !== "fire")
      scene.windowEvents.flash(1, time);
    scene.resize();
    values.push(mean());
  }
  return values;
}
