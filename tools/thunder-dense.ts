// Dense-storm measurement: peak, loudness and block cost at high thunder rates.
// Usage: bun tools/thunder-dense.ts [rate=60] [seconds=60] [tier=2]
import { Engine, type EngineEvent } from "../packages/engine/src";
import {
  createDefaultScene,
  director,
  directorSlice,
  type LightningCandidate,
} from "../packages/scene/src";
import { loudnessStats, shortTermLoudness } from "../tests/audio/loudness";

const sr = 48000;
export function denseStorm(
  rate: number,
  seconds: number,
  quality: 0 | 1 | 2 = 2,
  opts: { distance?: number; spread?: number; intensity?: number } = {},
) {
  const scene = createDefaultScene(11);
  scene.thunder.rate = rate;
  scene.thunder.distance = opts.distance ?? 1;
  scene.thunder.spread = opts.spread ?? 1.5;
  scene.rain.intensity = opts.intensity ?? 0.9;
  const engine = new Engine({ sampleRate: sr, seed: 11, quality });
  engine.setScene(scene, 0);
  const candidates = director(directorSlice(scene), 0, seconds)
    .events.filter(
      (e): e is LightningCandidate & { t: number } => e.type === "lightning",
    )
    .sort((a, b) => a.t - b.t);
  const frames = seconds * sr;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const events: EngineEvent[] = [];
  let next = 0,
    accepted = 0,
    worst = 0,
    total = 0;
  for (let frame = 0; frame < frames; frame += 128) {
    while (next < candidates.length && candidates[next].t * sr < frame + 128) {
      if (engine.offerStrike(candidates[next], candidates[next].t)) accepted++;
      next++;
    }
    const t0 = performance.now();
    engine.render(
      left.subarray(frame, frame + 128),
      right.subarray(frame, frame + 128),
      128,
    );
    const ms = performance.now() - t0;
    total += ms;
    if (frame > sr) worst = Math.max(worst, ms);
  }
  engine.drainEvents(events);
  let peak = 0;
  for (let i = 0; i < frames; i++)
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const loud = shortTermLoudness(left, right, sr).subarray(30);
  const stats = loudnessStats(loud);
  return {
    accepted,
    candidates: candidates.length,
    peakDb: 20 * Math.log10(peak),
    maxLufs: Math.max(...loud),
    meanLufs: loud.reduce((a, b) => a + b, 0) / loud.length,
    ...stats,
    avgMsBlock: total / (frames / 128),
    worstMsBlock: worst,
    left,
    right,
  };
}
if (import.meta.main) {
  const [rate = "60", seconds = "60", tier = "2"] = process.argv.slice(2);
  const { left, right, ...r } = denseStorm(+rate, +seconds, +tier as 0 | 1 | 2);
  console.log(JSON.stringify(r, null, 1));
}
