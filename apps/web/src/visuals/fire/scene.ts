// Fire scene: canvas, quality tiers, pass orchestration and context loss.
import type { FireParams, FireTimelineChunk } from "@hold-please/scene";
import { connectFireScene } from "../../audio/fireEvents";
import type { VisualParams } from "../params";
import type { Quality } from "../quality";
import bloom from "../shaders/bloom.glsl?raw";
import vertex from "../shaders/screen.glsl?raw";
import { visualClock } from "../VisualClock";
import { calm, motionPhase, transition, unit } from "./appearance";
import { watchContext } from "./context";
import { createEvents, eventMotion, type FireVisualEvent } from "./events";
import { fallback, recover } from "./fallback";
import { passes as flame } from "./flame";
import { FireGovernor, FireStep, initialFireTier } from "./governor";
import { passes as logs } from "./logs";
import { fireParams } from "./params";
import { passes as particles } from "./particles";
import { housingFor, rooms } from "./registry";
import type {
  CreatePass,
  FireOptions,
  Frame,
  Housing,
  Pass,
  Room,
} from "./types";
import { screenWakeLock } from "./wakeLock";
import { createRainWindow } from "./window";
import { windowWeather } from "./windowWeather";

const fragments = import.meta.glob<string>("./shaders/*.glsl", {
  query: "?raw",
  import: "default",
  eager: true,
});
const sources = {
  ...Object.fromEntries(
    Object.entries(fragments).map(([path, src]) => [path.slice(10, -5), src]),
  ),
  vertex,
  bloom,
};
const factories = { ...flame, ...logs, ...particles };
export function createFireScene(
  canvas: HTMLCanvasElement,
  opts: FireOptions & { eventLatencyOffset?: number },
) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
  const controller = new FireGovernor();
  const clock = opts.clock ?? visualClock();
  let { params, curves, quality = "auto" } = opts;
  const wake = screenWakeLock(document, navigator);
  const weather = windowWeather(clock);
  let pane: ReturnType<typeof createRainWindow> | undefined;
  let rain: Partial<VisualParams> | null = null;
  let prior: number | undefined,
    lastRefresh: number | undefined,
    largestGap = 0,
    raf = 0,
    paused = document.hidden,
    dead = false,
    broken = false;
  const active = new Map<Pass, ReturnType<CreatePass>>();
  const textures = new Map<Pass, WebGLTexture>();
  const events = createEvents(opts.eventLatencyOffset);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let overrideMotion = opts.reducedMotion;
  const initialMotion = overrideMotion ?? motion.matches;
  const easeMotion = transition(Number(initialMotion));
  const phaseAt = motionPhase(initialMotion);
  let dim = unit(opts.dim ?? 0);
  let targetDim = dim;
  const easeDim = transition(dim);
  let reduction = Number(initialMotion);
  function release() {
    pane?.destroy();
    pane = undefined;
    for (const pass of active.values()) pass.destroy();
    active.clear();
    textures.clear();
  }
  function draw() {
    if (paused || dead) return;
    const tier = controller.stats.tier;
    canvas.hidden = tier === 0;
    if (!tier || context.lost || dead) return;
    const time = clock();
    const uniforms = fireParams(params, curves, time);
    const currentEvents = events.sample(time);
    const phase = phaseAt(time, reduction);
    const motionWeight = 1 - reduction;
    uniforms.flameScale *=
      1 + motionWeight * events.light(time, false, currentEvents);
    if (motionWeight && currentEvents.length) {
      const effect = eventMotion(time, currentEvents);
      uniforms.flameScale *= calm(effect.flame, 1, reduction);
      uniforms.gust += effect.lean * motionWeight;
      uniforms.smoke += 0.2 * effect.steam * motionWeight;
      uniforms.logShift = 0.025 * effect.logShift * motionWeight;
    }
    if (!gl || broken) {
      fallback(canvas, uniforms.clear, dim);
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(...uniforms.clear, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const room: Room = rooms[params.room.kind];
    let housing: Housing = housingFor(params);
    if (housing.surround === "hearth" && canvas.width >= canvas.height) {
      uniforms.projection *= 1 + 0.18 / Math.max(1, uniforms.projection);
    }
    if (housing.surround === "hearth" && canvas.width < canvas.height) {
      uniforms.projection *= Math.min(1.52, canvas.height / canvas.width);
      const showPane = rain && room === rooms.living;
      const center = showPane ? 0.34 : 0.48;
      if (showPane) uniforms.projection = Math.min(0.94, uniforms.projection);
      housing = {
        ...housing,
        light: [center, showPane ? 0.64 : 0.53, housing.light[2]],
        camera: [center, 0.5, housing.camera[2]],
      };
    }
    const scale = controller.stats.resolutionScale;
    const frame: Frame = {
      width: Math.max(1, Math.round(gl.drawingBufferWidth * scale)),
      height: Math.max(1, Math.round(gl.drawingBufferHeight * scale)),
      events: currentEvents,
      textures,
      time,
      seed: opts.seed ?? 1,
      tier,
      qualityStep: controller.stats.step,
      uniforms,
      housing,
      room,
      window: rain,
      reduction,
      phase,
      dim,
    };
    try {
      for (const name of housing.passes) {
        if (
          name === "haze" &&
          (tier !== 2 ||
            frame.qualityStep >= FireStep.Atmosphere ||
            reduction === 1)
        ) {
          textures.delete("haze");
          continue;
        }
        const factory =
          housing.factories?.[name] ??
          room.factories?.[name] ??
          (name === "room" ? room.create : factories[name]);
        if (!factory) continue;
        let pass = active.get(name);
        if (!pass) {
          pass = factory(gl, sources);
          active.set(name, pass);
        }
        pass.draw(frame);
      }
      if (rain && room === rooms.living) {
        pane ??= createRainWindow(gl, sources, weather);
        pane.draw(frame);
      }
      if (frame.presented && !gl.isContextLost()) recover(canvas);
    } catch (error) {
      if (gl.isContextLost()) return;
      // A failed link or incomplete target would otherwise throw every frame.
      console.error(error);
      broken = true;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      release();
      canvas.hidden = false;
      fallback(canvas, uniforms.clear, dim);
    }
  }
  function resize() {
    const width = Math.max(1, Math.round(canvas.clientWidth));
    const height = Math.max(1, Math.round(canvas.clientHeight));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    draw();
  }
  function tick(stamp: number) {
    raf = 0;
    if (paused || dead || context.lost) return;
    if (lastRefresh !== undefined)
      largestGap = Math.max(largestGap, stamp - lastRefresh);
    lastRefresh = stamp;
    if (
      controller.stats.step === FireStep.Capped &&
      prior !== undefined &&
      stamp - prior < 1000 / 30 - 0.5
    ) {
      raf = requestAnimationFrame(tick);
      return;
    }
    const before = controller.stats.tier;
    if (prior !== undefined)
      controller.sample(stamp - prior, quality === "auto", largestGap);
    largestGap = 0;
    const dt =
      prior === undefined
        ? 0
        : Math.min(0.1, Math.max(0, (stamp - prior) / 1000));
    reduction = easeMotion(Number(overrideMotion ?? motion.matches), dt);
    dim = easeDim(targetDim, dt);
    prior = stamp;
    if (before !== controller.stats.tier) {
      broken = false;
      if (!controller.stats.tier) wake.setRunning(false);
      resize();
    } else draw();
    if (controller.stats.tier) raf = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    prior = undefined;
    lastRefresh = undefined;
    largestGap = 0;
    controller.reset();
  }
  function start() {
    if (!raf && !paused && !dead && !context.lost && controller.stats.tier)
      raf = requestAnimationFrame(tick);
  }
  function setQuality(q: Quality) {
    quality = q;
    // A failed pass may belong to the old tier (tier 1 skips haze); a repeat failure sets this again.
    broken = false;
    controller.settle(q === "auto" ? initialFireTier(window.innerWidth) : q);
    canvas.hidden = !controller.stats.tier;
    resize();
    stop();
    start();
    wake.setRunning(!paused && !context.lost && controller.stats.tier !== 0);
  }
  function onLost() {
    wake.setRunning(false);
    release();
    stop();
    fallback(canvas, fireParams(params, curves, clock()).clear, dim);
  }
  function restore() {
    broken = false;
    resize();
    start();
    wake.setRunning(!paused && controller.stats.tier !== 0);
  }
  const context = watchContext(canvas, gl, onLost, restore);
  setQuality(quality);
  const disconnectEvents = connectFireScene(events);
  return {
    stats: controller.stats,
    event(e: FireVisualEvent, at = clock()) {
      events.event(e, at);
    },
    setQuality,
    setDim(value: number) {
      targetDim = unit(value);
    },
    setReducedMotion(value?: boolean) {
      overrideMotion = value;
    },
    resize,
    setParams(p: FireParams, c?: FireTimelineChunk["curves"]) {
      if (
        params.room.kind !== p.room.kind ||
        housingFor(params) !== housingFor(p)
      ) {
        release();
        broken = false;
      }
      params = p;
      curves = c;
      if (controller.stats.step !== FireStep.Capped) draw();
    },
    windowEvents: weather as Pick<typeof weather, "flash" | "glassHit">,
    setWindow(p: Partial<VisualParams> | null) {
      rain = p;
      if (!p) {
        pane?.destroy();
        pane = undefined;
      }
      if (controller.stats.step !== FireStep.Capped) draw();
    },
    pause() {
      paused = true;
      wake.setRunning(false);
      stop();
    },
    resume() {
      paused = false;
      wake.setRunning(!context.lost && controller.stats.tier !== 0);
      start();
    },
    destroy() {
      dead = true;
      wake.destroy();
      disconnectEvents();
      stop();
      release();
      recover(canvas);
      context.destroy();
    },
  };
}
export type FireScene = ReturnType<typeof createFireScene>;
