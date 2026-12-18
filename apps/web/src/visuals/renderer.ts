// Three-pass WebGL2 renderer and rain event bridge.

import { Flashes, type StrikeShape } from "./flash";
import {
  clamp,
  daylight,
  defaults,
  dropUnit,
  listeners,
  normalize,
  palette,
  type VisualParams,
} from "./params";
import { type Quality, QualityController, type Tier } from "./quality";
import backdrop from "./shaders/backdrop.glsl?raw";
import bloomSource from "./shaders/bloom.glsl?raw";
import composite from "./shaders/composite.glsl?raw";
import glassSource from "./shaders/glass.glsl?raw";
import vertex from "./shaders/screen.glsl?raw";
import { visualClock } from "./VisualClock";

export interface RainGlass {
  setParams(p: Partial<VisualParams>, crossfadeSec?: number): void;
  glassHit(x: number, size?: number): void;
  flash(strength: number, at?: number, shape?: StrikeShape): void;
  setQuality(q: Quality): void;
  readonly stats: QualityController["stats"];
  pause(): void;
  resume(): void;
  resize(): void;
  destroy(): void;
}
function program(gl: WebGL2RenderingContext, fragment: string) {
  const prog = gl.createProgram();
  const fail = (message: string): never => {
    gl.deleteProgram(prog);
    throw Error(message);
  };
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return fail("Shader allocation failed");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      return fail(log ?? "Shader compile failed");
    }
    gl.attachShader(prog, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
    return fail(gl.getProgramInfoLog(prog) ?? "Program link failed");
  const locations = new Map<string, WebGLUniformLocation | null>();
  return {
    prog,
    use: () => gl.useProgram(prog),
    u: (key: string) => {
      if (!locations.has(key))
        locations.set(key, gl.getUniformLocation(prog, key));
      return locations.get(key) ?? null;
    },
  };
}
function target(gl: WebGL2RenderingContext, mips: boolean) {
  const tex = gl.createTexture(),
    fb = gl.createFramebuffer();
  return {
    tex,
    fb,
    size(w: number, h: number) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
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
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        tex,
        0,
      );
    },
    dispose() {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fb);
    },
  };
}
export function createRainGlass(
  canvas: HTMLCanvasElement,
  opts: {
    quality?: Quality;
    ghost?: HTMLCanvasElement | null;
    reducedMotion?: boolean;
    clock?: () => number;
  } = {},
): RainGlass | null {
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!context || context.isContextLost()) return null;
  const gl = context;
  const maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
  const built: ReturnType<typeof program>[] = [];
  const build = (fragment: string) => {
    try {
      const p = program(gl, fragment);
      built.push(p);
      return p;
    } catch (err) {
      for (const p of built) gl.deleteProgram(p.prog);
      throw err;
    }
  };
  const liteSource = (source: string) =>
    source.replace("#version 300 es", "#version 300 es\n#define LITE");
  const skyFull = build(backdrop),
    skyLite = build(liteSource(backdrop)),
    full = build(glassSource),
    lite = build(liteSource(glassSource)),
    bloom = build(bloomSource),
    finish = build(composite);
  const levels = Array.from({ length: 3 }, () => target(gl, false));
  const background = target(gl, true),
    surface = target(gl, false);
  const clock = opts.clock ?? visualClock();
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = () => opts.reducedMotion || preference.matches;
  const flashes = new Flashes(),
    controller = new QualityController(),
    stats = controller.stats;
  let params = { ...defaults },
    targetParams = { ...defaults },
    mode = opts.quality ?? "auto",
    autoTier: Tier = 2;
  stats.tier = mode === "auto" ? 2 : mode;
  let colors = palette(params.timeOfDay),
    goal = colors,
    goalDay = daylight(params.timeOfDay),
    shelter = [0, 0, 0, 0],
    day = 0,
    variant = 0,
    fade = 0.5;
  let raf = 0,
    last: number | undefined,
    lastClock: number | undefined,
    sim = 0,
    frame = 0,
    dead = false,
    seed = 1489;
  let pending: Tier | undefined,
    benchmark = mode === "auto",
    benchMs = 0,
    benchFrames = 0,
    benchStart = 0;
  const benchmarkTarget = benchmark ? target(gl, false) : null;
  const events: { x: number; y: number; size: number; born: number }[] = [];
  const buffer = new Float32Array(24 * 4);
  let sized = "";
  function resize(redraw = true) {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    const scale = Math.min(
      stats.tier === 2 ? Math.min(devicePixelRatio, 1.5) : 0.6,
      Math.min(2560, maxTexture) / Math.max(w, h),
    );
    stats.resolutionScale = stats.tier ? scale : 0;
    canvas.style.opacity = stats.tier && !benchmark ? "1" : "0";
    if (!stats.tier) return;
    const width = Math.max(2, Math.round(w * scale)),
      height = Math.max(2, Math.round(h * scale));
    const key = `${stats.tier}:${width}x${height}:${benchmark}`;
    if (key === sized) return;
    sized = key;
    canvas.width = width;
    canvas.height = height;
    background.size(canvas.width >> 1, canvas.height >> 1);
    surface.size(canvas.width, canvas.height);
    for (let i = 0; i < levels.length; i++) {
      const level = levels[i];
      level.size(
        stats.tier === 2 ? Math.max(1, canvas.width >> (i + 1)) : 1,
        stats.tier === 2 ? Math.max(1, canvas.height >> (i + 1)) : 1,
      );
    }
    if (benchmark) benchmarkTarget?.size(canvas.width, canvas.height);
    // Assigning canvas.width clears the buffer; draw before this frame paints.
    if (redraw && !benchmark && last !== undefined) render(0, clock());
  }
  const ghost = opts.ghost ?? null;
  function snapshot() {
    if (!ghost) return;
    ghost.width = canvas.width;
    ghost.height = canvas.height;
    ghost.getContext("2d")?.drawImage(canvas, 0, 0);
    ghost.style.transition = "none";
    ghost.style.opacity = "1";
    void ghost.offsetWidth;
    ghost.style.transition = "";
    ghost.style.opacity = "0";
  }
  function switchTier(from: Tier, to: Tier) {
    if (from && to && !benchmark) {
      stats.tier = from;
      render(0, clock());
      snapshot();
    }
    stats.tier = to;
    resize(false);
  }
  const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  const blended = [
    "glass",
    "blur",
    "intensity",
    "windSpeed",
    "windDirection",
    "flash",
    "mass",
    "storm",
    "forest",
    "meadow",
    "roof",
    "street",
    "safeX",
    "safeY",
  ] as const;
  const glowNames = ["glow0", "glow1", "glow2"];
  function render(dt: number, now: number) {
    const w = canvas.width,
      h = canvas.height,
      alpha = fade <= 0 ? 1 : 1 - Math.exp((-dt * 5) / fade);
    for (const key of blended)
      params[key] += (targetParams[key] - params[key]) * alpha;
    for (let i = 0; i < colors.length; i++)
      colors[i] += (goal[i] - colors[i]) * alpha;
    for (let i = 0; i < shelter.length; i++)
      shelter[i] +=
        (Number(params.listener === listeners[i + 1]) - shelter[i]) * alpha;
    variant += (params.variant - variant) * alpha;
    day += (goalDay - day) * alpha;
    const flash = flashes.value(now, !!reduced()) * params.flash;
    gl.bindFramebuffer(gl.FRAMEBUFFER, background.fb);
    gl.viewport(0, 0, w >> 1, h >> 1);
    const sky = stats.tier === 2 ? skyFull : skyLite;
    sky.use();
    gl.uniform1i(sky.u("hasBolt"), Number(!!flashes.channel));
    if (flashes.current) {
      const { main, branches } = flashes.current;
      gl.uniform1fv(sky.u("boltX[0]"), main);
      gl.uniform1fv(sky.u("forkA[0]"), branches[0].x);
      gl.uniform1i(sky.u("forkRowA"), branches[0].row);
      gl.uniform1i(sky.u("forkRowB"), branches[1]?.row ?? -1);
      if (branches[1]) gl.uniform1fv(sky.u("forkB[0]"), branches[1].x);
    }
    gl.uniform3f(sky.u("zenith"), colors[0], colors[1], colors[2]);
    gl.uniform3f(sky.u("horizon"), colors[3], colors[4], colors[5]);
    gl.uniform4fv(sky.u("shelter"), shelter);
    gl.uniform1f(sky.u("time"), sim);
    gl.uniform1f(sky.u("aspect"), w / h);
    gl.uniform1f(sky.u("day"), day);
    gl.uniform1f(sky.u("variant"), variant);
    gl.uniform1f(sky.u("strike"), flash);
    gl.uniform1f(sky.u("storm"), params.storm);
    gl.uniform1f(sky.u("forest"), params.forest);
    gl.uniform1f(sky.u("meadow"), params.meadow);
    gl.uniform1f(sky.u("roof"), params.roof);
    gl.uniform1f(sky.u("street"), params.street);
    gl.uniform2f(sky.u("safe"), params.safeX, params.safeY);
    draw();
    gl.bindFramebuffer(gl.FRAMEBUFFER, surface.fb);
    gl.viewport(0, 0, w, h);
    gl.bindTexture(gl.TEXTURE_2D, background.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    const glass = stats.tier === 2 ? full : lite;
    glass.use();
    gl.uniform1f(glass.u("time"), sim);
    gl.uniform1f(glass.u("aspect"), w / h);
    gl.uniform1f(glass.u("layoutSeed"), variant * 39.7);
    gl.uniform1f(glass.u("density"), params.intensity * params.glass);
    gl.uniform1f(glass.u("glass"), params.glass);
    gl.uniform1f(glass.u("blur"), params.blur);
    gl.uniform1f(glass.u("wind"), params.windDirection * params.windSpeed);
    gl.uniform1f(glass.u("strike"), flash);
    gl.uniform1f(glass.u("mass"), params.mass);
    gl.uniform4fv(glass.u("shelter"), shelter);
    gl.uniform2f(glass.u("safe"), params.safeX, params.safeY);
    gl.uniform1f(
      glass.u("unit"),
      dropUnit(canvas.clientWidth, canvas.clientHeight),
    );
    while (events[0] && sim - events[0].born > 3) events.shift();
    for (let i = 0; i < events.length; i++) {
      const e = events[i],
        offset = i * 4;
      buffer[offset] = e.x;
      buffer[offset + 1] = e.y;
      buffer[offset + 2] = e.size;
      buffer[offset + 3] = clamp(3 - sim + e.born);
    }
    gl.uniform4fv(glass.u("hits[0]"), buffer);
    gl.uniform1i(glass.u("hitCount"), events.length);
    draw();
    if (stats.tier === 2) {
      bloom.use();
      for (let i = 0; i < levels.length; i++) {
        const level = levels[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, level.fb);
        gl.viewport(0, 0, Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)));
        gl.bindTexture(gl.TEXTURE_2D, i ? levels[i - 1].tex : surface.tex);
        gl.uniform1i(bloom.u("prefilter"), Number(!i));
        draw();
      }
    }
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(
      gl.FRAMEBUFFER,
      benchmark && benchmarkTarget ? benchmarkTarget.fb : null,
    );
    gl.bindTexture(gl.TEXTURE_2D, surface.tex);
    finish.use();
    gl.uniform1i(finish.u("bloomEnabled"), Number(stats.tier === 2));
    gl.uniform1f(finish.u("strike"), flash);
    for (let i = 0; i < levels.length; i++) {
      const level = levels[i];
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, level.tex);
      gl.uniform1i(finish.u(glowNames[i]), i + 1);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(finish.u("frame"), frame++);
    gl.uniform1f(finish.u("grain"), stats.tier === 2 ? 0.013 : 0.005);
    draw();
  }
  function tick(stamp: number) {
    if (dead || gl.isContextLost()) return;
    const delta = last === undefined ? 0 : Math.max(0, stamp - last);
    last = stamp;
    const dt = Math.min(0.05, delta / 1000);
    const now = clock();
    sim +=
      Math.min(dt, Math.max(0, now - (lastClock ?? now))) *
      (reduced() ? 0.5 : 1);
    lastClock = now;
    if (benchmark) {
      if (!benchFrames) benchStart = stamp;
      const start = performance.now();
      render(dt, clock());
      gl.finish();
      benchMs += performance.now() - start;
      benchFrames++;
      if (benchFrames >= 3 && stamp - benchStart >= 350) {
        benchmark = false;
        autoTier =
          benchMs / benchFrames > (navigator.hardwareConcurrency <= 4 ? 10 : 15)
            ? 1
            : 2;
        controller.settle(autoTier);
        benchmarkTarget?.dispose();
        resize(false);
      }
    } else {
      if (pending !== undefined) {
        const to = pending;
        pending = undefined;
        if (to !== stats.tier) switchTier(stats.tier, to);
        else resize(false);
        controller.settle(to);
      }
      const before = stats.tier;
      if (delta) controller.sample(delta, mode === "auto");
      if (mode === "auto") autoTier = stats.tier;
      if (stats.tier !== before) switchTier(before, stats.tier);
      if (stats.tier) render(dt, clock());
    }

    raf = requestAnimationFrame(tick);
  }
  function pause() {
    cancelAnimationFrame(raf);
    raf = 0;
    last = undefined;
    controller.reset();
  }
  function resume() {
    if (!dead && !raf) raf = requestAnimationFrame(tick);
  }
  resize();
  resume();
  return {
    stats,
    pause,
    resume,
    resize,
    setParams(p, seconds = 0.5) {
      targetParams = normalize(p, targetParams);
      if (seconds === 0) params = { ...targetParams };
      params.timeOfDay = targetParams.timeOfDay;
      params.listener = targetParams.listener;
      params.variant = targetParams.variant;
      goal = palette(params.timeOfDay);
      goalDay = daylight(params.timeOfDay);
      if (seconds === 0) {
        colors = goal;
        day = goalDay;
        variant = params.variant;
        shelter = shelter.map((_, i) =>
          Number(params.listener === listeners[i + 1]),
        );
      }
      fade = seconds;
    },
    glassHit(x, size = 0.5) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      if (events.length === 24) events.shift();
      events.push({
        x: clamp(x),
        y: 0.07 + (0.86 * seed) / 4294967296,
        size: 0.008 + 0.014 * clamp(size),
        born: sim,
      });
    },
    flash(strength, at = clock(), shape) {
      flashes.add(at, strength, clock(), shape);
    },
    setQuality(q) {
      if (mode === q) return;
      mode = q;
      if (benchmark) benchmarkTarget?.dispose();
      benchmark = false;
      pending = q === "auto" ? autoTier : q;
      controller.reset();
    },
    destroy() {
      if (dead) return;
      if (benchmark) benchmarkTarget?.dispose();
      dead = true;
      pause();
      for (const p of built) gl.deleteProgram(p.prog);
      for (const level of levels) level.dispose();
      background.dispose();
      surface.dispose();
    },
  };
}
