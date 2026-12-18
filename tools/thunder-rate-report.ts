// Thunder rate evidence: accepted strikes/min, simultaneous voices, steals, flashes per second
// (raw versus after the flash limiter's merge), loudness and block cost per tier.
// Usage: bun tools/thunder-rate-report.ts [seconds=600] [outFile]
import { writeFileSync } from "node:fs";
import { Flashes } from "../apps/web/src/visuals/flash";
import { Engine, type EngineEvent } from "../packages/engine/src";
import {
  createDefaultScene,
  director,
  directorSlice,
  type LightningCandidate,
} from "../packages/scene/src";
import { denseStorm } from "./thunder-dense";

const sr = 48000;
const seconds = process.argv[2] === undefined ? 600 : Number(process.argv[2]);
if (!Number.isFinite(seconds) || seconds < 1)
  throw new Error(
    `seconds must be a number of at least 1, got "${process.argv[2]}"`,
  );
const out = process.argv[3];

function run(rate: number, intensity: number) {
  const scene = createDefaultScene(11);
  scene.thunder.rate = rate;
  scene.thunder.distance = 3;
  scene.thunder.spread = 1.5;
  scene.rain.intensity = intensity;
  const engine = new Engine({ sampleRate: sr, seed: 11, quality: 2 });
  engine.setScene(scene, 0);
  const candidates = director(directorSlice(scene), 0, seconds)
    .events.filter(
      (e): e is LightningCandidate & { t: number } => e.type === "lightning",
    )
    .sort((a, b) => a.t - b.t);
  const left = new Float32Array(128);
  const right = new Float32Array(128);
  const bus = (
    engine as unknown as {
      thunder: { stats: { active: number; stolen: number } };
    }
  ).thunder;
  const share = new Array(9).fill(0);
  const events: EngineEvent[] = [];
  const flashTimes: number[] = [];
  const flashes = new Flashes();
  const onsets: number[] = [];
  let merged = 0;
  let next = 0;
  let accepted = 0;
  const blocks = Math.floor((seconds * sr) / 128);
  for (let b = 0; b < blocks; b++) {
    const frame = b * 128;
    while (next < candidates.length && candidates[next].t * sr < frame + 128) {
      if (engine.offerStrike(candidates[next], candidates[next].t)) accepted++;
      next++;
    }
    engine.render(left, right, 128);
    share[Math.min(8, bus.stats.active)]++;
    events.length = 0;
    engine.drainEvents(events);
    for (const e of events)
      if (e.type === "lightning") {
        const t = e.frame / sr;
        flashTimes.push(t);
        const r = flashes.add(t, 0.8, t, {
          bearing: 0,
          distM: e.distM,
          strokes: 2,
          flashSeed: 1,
        });
        if (r === "added") onsets.push(t);
        else if (r === "merged") merged++;
      }
  }
  const bins = Math.ceil(seconds);
  const raw = new Array(bins).fill(0);
  const aft = new Array(bins).fill(0);
  for (const t of flashTimes) raw[Math.min(bins - 1, Math.floor(t))]++;
  for (const t of onsets) aft[Math.min(bins - 1, Math.floor(t))]++;
  const hist = (a: number[]) => {
    const h = [0, 0, 0, 0, 0, 0];
    for (const c of a) h[Math.min(5, c)]++;
    return h;
  };
  let slideMax = 0;
  for (let i = 0; i < onsets.length; i++) {
    let c = 1;
    while (i + c < onsets.length && onsets[i + c] - onsets[i] < 1) c++;
    slideMax = Math.max(slideMax, c);
  }
  const total = share.reduce((a, b) => a + b, 0);
  return {
    rate,
    intensity,
    candidates: candidates.length,
    accepted,
    acceptedPerMin: (accepted * 60) / seconds,
    effective: Math.min(
      60,
      rate * Math.min(2.5, Math.max(0.05, (intensity / 0.6) ** 2)),
    ),
    voicesShare: share.map((n) => Number(((100 * n) / total).toFixed(2))),
    steals: bus.stats.stolen,
    flashSecondsRaw: hist(raw),
    flashSecondsAfterMerge: hist(aft),
    flashesMerged: merged,
    maxOnsetsIn1s: slideMax,
  };
}

const rows = [
  run(6, 0.6),
  run(12, 0.6),
  run(30, 0.6),
  run(60, 0.6),
  run(30, 0.9),
  run(60, 0.9),
];
const dense = [12, 30, 60].map((rate) => {
  const { left, right, ...r } = denseStorm(rate, 60, 2);
  return {
    rate,
    peakDb: r.peakDb,
    meanLufs: r.meanLufs,
    p5p95: r.range,
    worstMsBlock: r.worstMsBlock,
  };
});
const tiers = ([0, 1, 2] as const).map((tier) => {
  const { left, right, ...r } = denseStorm(60, 60, tier);
  return { tier, avgMsBlock: r.avgMsBlock, worstMsBlock: r.worstMsBlock };
});
const result = { seconds, rows, dense, tiers };
const text = JSON.stringify(result, null, 1);
if (out) writeFileSync(out, text);
console.log(text);
