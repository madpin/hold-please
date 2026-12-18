import { describe, expect, test } from "bun:test";
import { Engine } from "../../packages/engine/src";
import {
  director,
  directorSlice,
  getPreset,
  type PresetId,
  type Scene,
  type TimelineChunk,
} from "../../packages/scene/src";
import { loudnessStats, shortTermLoudness } from "./loudness";

const rate = 48000;

type Timeline = "none" | "director" | "wobble";

// Renders like the web player: 128-frame blocks, 300 s chunks pushed one ahead.
function render(id: PresetId, seconds: number, timeline: Timeline) {
  const preset = getPreset(id);
  if (!preset) throw new Error(`unknown preset ${id}`);
  const scene: Scene = structuredClone(preset);
  scene.thunder.rate = 0;
  if (timeline === "wobble") scene.rain.variability = 1;
  const engine = new Engine({ sampleRate: rate, seed: scene.seed });
  engine.setScene(scene, 0);
  const slice = directorSlice(scene);
  const chunk = (from: number): TimelineChunk => {
    const full = director(slice, from, 300);
    if (timeline !== "wobble") return full;
    return { ...full, events: [], curves: { wobble: full.curves.wobble } };
  };
  const frames = seconds * rate;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const pushed = new Set<number>();
  for (let frame = 0; frame < frames; frame += 128) {
    const t = frame / rate;
    const from = Math.floor(t / 300) * 300;
    if (timeline !== "none")
      for (const start of [from, from + 300])
        if (!pushed.has(start) && (start === from || t >= from + 240)) {
          pushed.add(start);
          engine.pushTimeline(chunk(start));
        }
    engine.render(
      left.subarray(frame, frame + 128),
      right.subarray(frame, frame + 128),
      128,
    );
  }
  // Skip the first 3 s while the reverb fills.
  return loudnessStats(shortTermLoudness(left, right, rate).subarray(30));
}

const timeout = 60_000;

describe("loudness stays steady", () => {
  // A static bed measures 0.6 to 0.9 LU p5-p95 over 120 s (before the fix
  // these presets ranged 1.8 to 5.1 LU directed), so 1.2 LU allows drop
  // statistics only.
  test.each([
    "drizzle-leaves",
    "tin-roof-night",
    "distant-thunderstorm",
  ] as const)(
    "%s without a director: p5-p95 <= 1.2 LU, 3 s means move <= 1 LU in 10 s",
    (id) => {
      const stats = render(id, 120, "none");
      expect(stats.range).toBeLessThanOrEqual(1.2);
      expect(stats.change10s).toBeLessThanOrEqual(1);
    },
    timeout,
  );

  // Before the fix, over the same 300 s: 3 s-mean spread 2.5 to 4.7 LU and
  // 10 s changes up to 1.7 LU (up to 4.2 LU over 600 s with thunder).
  test.each([
    "forest-after-rain",
    "window-storm",
    "porch-summer-storm",
    "distant-thunderstorm",
    "car-rain",
  ] as const)(
    "%s directed: 3 s means spread <= 3 LU and move <= 1.5 LU in 10 s",
    (id) => {
      const stats = render(id, 300, "director");
      expect(stats.meanSpread).toBeLessThanOrEqual(3);
      expect(stats.change10s).toBeLessThanOrEqual(1.5);
    },
    timeout,
  );

  // Known remaining case, tracked as a follow-up: tent-downpour is limited by
  // loud canvas close-drop hits and wind, not by the director (single drops
  // move 3 s means by 2.3 LU in 10 s even without one, on master too). Its
  // bounds are looser than the strict ones above and sit just over today's
  // 600 s numbers (4.0 / 3.6 / 2.6 LU, before the fix 5.1 / 5.1 / 2.9).
  test(
    "tent-downpour directed (known case): p5-p95 <= 4.5 LU, 3 s means spread <= 4 LU and move <= 3 LU in 10 s",
    () => {
      const stats = render("tent-downpour", 300, "director");
      expect(stats.range).toBeLessThanOrEqual(4.5);
      expect(stats.meanSpread).toBeLessThanOrEqual(4);
      expect(stats.change10s).toBeLessThanOrEqual(3);
    },
    timeout,
  );

  // Full-depth wobble alone (variability 1) moved distant-thunderstorm's
  // p5-p95 by 1.4 LU before the fix. These two presets have a static floor
  // of about 0.6 LU, so 0.8 LU leaves 0.2 LU for the wobble.
  test.each(["drizzle-leaves", "tin-roof-night"] as const)(
    "%s with full-depth wobble only: p5-p95 <= 0.8 LU",
    (id) => {
      expect(render(id, 180, "wobble").range).toBeLessThanOrEqual(0.8);
    },
    timeout,
  );
});
