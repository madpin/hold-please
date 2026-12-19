// Live fire frame timings and governor decisions for headless Chromium.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  FIRE_FRAME_BUDGET_MS,
  FireStep,
} from "../apps/web/src/visuals/fire/governor";

const families = [
  "fire/wood-hearth",
  "fire/wood-stove",
  "fire/campfire",
  "fire/yule-log",
  "fire/candle",
  "fire/chiminea",
  "fire/electric-flame",
  "mix/hearth-rain",
];

interface Profile {
  mode: string;
  resume: boolean;
  observeSeconds: number;
  width: number;
  height: number;
  dpr: number;
  cpu: number;
  gpu: boolean;
  url: URL;
  call(method: string, params?: Record<string, unknown>): Promise<unknown>;
  evaluate(expression: string): Promise<unknown>;
  out: string;
  errors: string[];
}

interface Sample {
  time: number;
  step: number;
  tier: number;
  resolutionScale: number;
}

interface Result {
  preset: string;
  quality: number | "auto";
  states: Sample[];
  elapsed: number;
  samples: number[];
  median: number | null;
  p95: number | null;
  renderer: string;
  settled: boolean;
}

// Count each RAF that actually submits draws once, including capped frames.
const observe = `
window.fireTiming = { enabled: false, stamps: [] };
const nativeRAF = window.requestAnimationFrame.bind(window);
const proto = WebGL2RenderingContext.prototype;
const draw = proto.drawArrays, bind = proto.bindFramebuffer;
const create = proto.createProgram, remove = proto.deleteProgram;
const targets = new WeakMap(), programs = new Set();
proto.bindFramebuffer = function(target, fb) {
  if (target === this.FRAMEBUFFER || target === this.DRAW_FRAMEBUFFER) targets.set(this, fb);
  return bind.call(this, target, fb);
};
proto.createProgram = function() {
  const program = create.call(this);
  if (program) programs.add(program);
  return program;
};
proto.deleteProgram = function(program) {
  programs.delete(program);
  return remove.call(this, program);
};
fireTiming.link = gl => {
  for (const program of programs)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program) || "Invalid fire program");
};
let submitted = false;
WebGL2RenderingContext.prototype.drawArrays = function(...args) {
  if (!targets.get(this)) submitted = true;
  return draw.apply(this, args);
};
window.requestAnimationFrame = callback => nativeRAF(stamp => {
  submitted = false;
  callback(stamp);
  if (submitted && fireTiming.enabled && fireTiming.stamps.at(-1) !== stamp)
    fireTiming.stamps.push(stamp);
});
`;

export async function profileFire(p: Profile) {
  const qualities: (number | "auto")[] =
    p.mode === "governor"
      ? ["auto"]
      : p.mode === "fixed"
        ? [2, 1, 0]
        : p.mode === "gate"
          ? [1]
          : [];
  if (
    !qualities.length ||
    ![1, 4, 6].includes(p.cpu) ||
    ![1, 2, 3].includes(p.dpr)
  )
    throw Error("Use --perf fixed|governor|gate, --cpu 1|4|6 and --dpr 1|2|3");
  if (!Number.isFinite(p.observeSeconds) || p.observeSeconds < 0)
    throw Error("--observe needs a non-negative number of seconds");
  const prefix = `${p.gpu ? "metal" : "swiftshader"}-${p.width}x${p.height}-dpr${p.dpr}-cpu${p.cpu}-${p.mode}`;
  mkdirSync(p.out, { recursive: true });
  const checkpoint = Bun.file(join(p.out, `${prefix}.json`));
  // Rows only transfer between runs that measured the same experiment.
  const config = JSON.stringify({
    observeSeconds: p.observeSeconds,
    params: [...p.url.searchParams]
      .filter(([key]) => !["preset", "tier", "quality", "t"].includes(key))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  });
  let rows: Result[] = [];
  if (p.resume && (await checkpoint.exists())) {
    const saved = (await checkpoint.json().catch(() => null)) as {
      config?: string;
      rows?: Result[];
    } | null;
    if (saved?.config === config && Array.isArray(saved.rows))
      rows = saved.rows;
    else console.warn("Ignoring checkpoint from a different configuration");
  }
  const savedRenderer = () => rows.at(-1)?.renderer ?? "";
  const save = async () => {
    const table = [
      "| Preset | Quality | Frames timed | Median ms | p95 ms | Governor steps |",
      "|---|---|---:|---:|---:|---|",
      ...rows.map(
        (r) =>
          `| ${r.preset} | ${r.quality} | ${r.samples.length} | ${r.median ?? "idle"} | ${r.p95 ?? "idle"} | ${r.states.map((s) => `${s.tier}/${s.step}`).join(" → ")}${r.settled ? "" : " (time limit)"} |`,
      ),
    ];
    await Bun.write(
      join(p.out, `${prefix}.json`),
      JSON.stringify({ config, rows }, null, 2),
    );
    await Bun.write(
      join(p.out, `${prefix}.md`),
      [`# ${prefix}`, "", savedRenderer(), "", ...table, ""].join("\n"),
    );
  };
  await p.call("Emulation.setDeviceMetricsOverride", {
    width: p.width,
    height: p.height,
    deviceScaleFactor: p.dpr,
    mobile: p.width < 600,
  });
  await p.call("Emulation.setCPUThrottlingRate", { rate: p.cpu });
  await p.call("Page.addScriptToEvaluateOnNewDocument", { source: observe });
  const url = new URL(p.url);
  const gateFamilies = [
    ...new Set([
      ...families,
      ...[
        "stove-open",
        "gas-log",
        "coal-grate",
        "fire-pit",
        "forge",
        "sauna-stove",
        "torch",
      ].map((id) => `fire/${id}`),
    ]),
  ];
  for (const preset of p.mode === "gate" ? gateFamilies : families) {
    for (const quality of qualities) {
      if (rows.some((row) => row.preset === preset && row.quality === quality))
        continue;
      url.searchParams.set("preset", preset);
      url.searchParams.delete("t");
      if (quality === "auto") url.searchParams.delete("tier");
      else url.searchParams.set("tier", String(quality));
      await p.call("Page.navigate", { url: url.href });
      const deadline = performance.now() + 30000;
      while (
        !(await p.evaluate(
          `location.href === ${JSON.stringify(url.href)} && !!window.__fireShot && !!window.fireTiming`,
        ))
      ) {
        if (p.errors.length || performance.now() > deadline)
          throw Error(p.errors.join("\n") || "Demo unavailable");
        await Bun.sleep(100);
      }
      const renderer = String(
        await p.evaluate(`(() => {
        const c = document.querySelector("canvas");
        const gl = c.getContext("webgl2"), ext = gl.getExtension("WEBGL_debug_renderer_info");
        window.fireStats = __fireShot(3);
        if (${quality === 1 || quality === 2}) {
          // A linked compositor can create its bloom programs on the next draw.
          for (let i = 0; i < 4; i++) {
            fireTiming.link(gl);
            __fireShot(3);
          }
          gl.finish();
        }
        if (innerWidth !== ${p.width} || innerHeight !== ${p.height} ||
            devicePixelRatio !== ${p.dpr})
          throw Error("Viewport metrics override did not take effect");
        return gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      })()`),
      );
      if (!renderer.toLowerCase().includes(p.gpu ? "metal" : "swiftshader"))
        throw Error(`Unexpected GPU: ${renderer}`);
      const measured = await measure(p, quality);
      const { samples, states } = measured;
      const sorted = [...samples].sort((a, b) => a - b);
      const quantile = (q: number) =>
        sorted[Math.ceil(sorted.length * q) - 1] ?? null;
      const row = {
        preset,
        quality,
        ...measured,
        median: quantile(0.5),
        p95: quantile(0.95),
        renderer,
      };
      rows.push(row);
      console.log(
        prefix,
        preset,
        quality,
        samples.length,
        row.median,
        row.p95,
        JSON.stringify(states),
      );
      await save();
    }
  }
  // A resumed run with nothing left still restores the Markdown report.
  if (rows.length) await save();
}

async function measure(p: Profile, quality: number | "auto") {
  const states: Sample[] = [];
  const start = performance.now();
  let lastSlow = start;
  if (quality !== "auto") await Bun.sleep(quality === 0 ? 100 : 1500);
  for (;;) {
    const s = (await p.evaluate("({...fireStats})")) as Sample & {
      frameMsP95: number;
    };
    const elapsed = performance.now() - start;
    if (states.at(-1)?.step !== s.step || !states.length)
      states.push({
        time: Math.round(elapsed),
        step: s.step,
        tier: s.tier,
        resolutionScale: s.resolutionScale,
      });
    const budget =
      s.step === FireStep.Capped ? 1000 / 30 + 1 : FIRE_FRAME_BUDGET_MS;
    if (!s.frameMsP95 || s.frameMsP95 > budget) lastSlow = performance.now();
    const settled =
      quality !== "auto" ||
      !s.tier ||
      (elapsed >= Math.max(8000, p.observeSeconds * 1000) &&
        elapsed - (states.at(-1)?.time ?? 0) > 5000 &&
        performance.now() - lastSlow >= 4000);
    if (
      !settled &&
      elapsed < Math.max(50000, p.observeSeconds * 1000 + 30000)
    ) {
      await Bun.sleep(400);
      continue;
    }
    const limit = p.mode === "gate" ? 121 : 41;
    const stamps = (await p.evaluate(`(async () => {
      fireTiming.stamps = [];
      fireTiming.enabled = true;
      const end = performance.now() + ${s.tier ? 18000 : 450};
      while (performance.now() < end && fireTiming.stamps.length < ${limit} && fireStats.step === ${s.step})
        await new Promise(resolve => setTimeout(resolve, 100));
      fireTiming.enabled = false;
      return fireStats.step === ${s.step} ? fireTiming.stamps.slice(0, ${limit}) : null;
    })()`)) as number[] | null;
    // A decision during sampling invalidates that set of intervals.
    if (!stamps) continue;
    const samples = stamps.slice(1).map((v, i) => +(v - stamps[i]).toFixed(2));
    if (
      (!samples.length && s.tier) ||
      (stamps.length && !s.tier) ||
      p.errors.length
    )
      throw Error(
        `Unexpected frame count ${stamps.length} at tier ${s.tier}: ${p.errors.join("\n")}`,
      );
    return {
      states,
      samples,
      settled,
      elapsed: Math.round(performance.now() - start),
    };
  }
}
