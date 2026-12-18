// Quick far-rain metrics table: bun tools/far-rain-probe.ts [--cases default] [--distances 25,100,800] [--sec 20] [--quality 2]
import { Engine } from "../packages/engine/src/index";
import {
  clampScene,
  createDefaultScene,
  getPreset,
  type Scene,
} from "../packages/scene/src/index";
import { OCTAVES, RATE, sliderFor, summarize } from "./far-rain-analysis";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const cases = opt("cases", "default").split(",");
const distances = opt("distances", "2,10,25,50,100,200,400,800")
  .split(",")
  .map(Number);
const sec = Number(opt("sec", "20"));
if (!(sec >= 20))
  throw new Error(
    "--sec must be at least 20 (2 s skipped at each end, 16 s modulation window)",
  );
const quality = Number(opt("quality", "2")) as 0 | 1 | 2;
const scenes: Record<string, () => Scene> = {
  default: () => createDefaultScene(1),
  "drizzle-leaves": () => getPreset("drizzle-leaves") as Scene,
  "tent-downpour": () => getPreset("tent-downpour") as Scene,
};
let base: ReturnType<typeof summarize> | undefined;
console.log(
  "case m | rms L500 L2k L8k tilt8k-500 centroid M/S | kurt 300-1k/1-3k/3-8k drift line | corr 250/500/1k/2k/4k/8k",
);
for (const name of cases) {
  base = undefined;
  for (const m of distances) {
    const scene = structuredClone(scenes[name]());
    scene.rain.distance = Math.min(1, sliderFor(m));
    scene.thunder.rate = 0;
    for (const kv of opt("set", "").split(",").filter(Boolean)) {
      const [path, value] = kv.split("=");
      const keys = path.split(".");
      const last = keys.pop() as string;
      let target = scene as unknown as Record<string, unknown>;
      for (const k of keys) target = target[k] as Record<string, unknown>;
      target[last] = Number(value);
    }
    const engine = new Engine({ sampleRate: RATE, seed: scene.seed, quality });
    engine.setScene(clampScene(scene), 0);
    const n = sec * RATE;
    const l = new Float32Array(n),
      r = new Float32Array(n);
    engine.render(l, r, n);
    const s = summarize(l, r);
    base ??= s;
    let mid = 0,
      side = 0;
    for (let i = 2 * RATE; i < n; i++) {
      mid += (l[i] + r[i]) ** 2 / 4;
      side += (l[i] - r[i]) ** 2 / 4;
    }
    const o = s.octaveDb;
    const f = (v: number, d = 1) => v.toFixed(d);
    console.log(
      `${name} ${m} | ${f(s.rmsDb)} ${f(o[1])} ${f(o[3])} ${f(o[5])} ${f(o[5] - o[1] - (base.octaveDb[5] - base.octaveDb[1]))} ${f(s.octaveCentroid, 0)} ${f(10 * Math.log10(side / mid))} | ${s.bands.map((b) => f(b.kurtosis)).join("/")} ${f(s.drift, 2)} ${f(s.blockLine)} | ${s.stereo
        .slice(0, 6)
        .map((b) => f(b.correlation, 2))
        .join("/")}`,
    );
  }
}
void OCTAVES;
