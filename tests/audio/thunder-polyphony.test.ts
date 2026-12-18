// Dense thunder: voice stealing, accounting, event delivery, CPU and peak at 60 strikes/min.
import { expect, test } from "bun:test";
import { Engine, type EngineEvent } from "../../packages/engine/src";
import {
  FADE_SEC,
  MAX_ACTIVE,
  ThunderBus,
} from "../../packages/engine/src/thunder/bus";
import {
  acceptStrike,
  type LightningCandidate,
  type ThunderScene,
} from "../../packages/engine/src/thunder/strike";
import {
  createDefaultScene,
  director,
  directorSlice,
} from "../../packages/scene/src";
import { denseStorm } from "../../tools/thunder-dense";

const sr = 48000;
const BLOCK = 128;
type Timed = LightningCandidate & { t: number };

function thunderScene(rate: number, distance: number, spread = 1) {
  const scene = createDefaultScene(11);
  scene.thunder.rate = rate;
  scene.thunder.distance = distance;
  scene.thunder.spread = spread;
  scene.rain.intensity = 0.9;
  return scene as ThunderScene & typeof scene;
}
function stream(
  scene: ThunderScene & { seed: number },
  seconds: number,
): Timed[] {
  return (
    director(directorSlice(scene as never), 0, seconds).events.filter(
      (e) => e.type === "lightning",
    ) as Timed[]
  )
    .filter((e) => acceptStrike(e, scene, scene.rain.intensity))
    .sort((a, b) => a.t - b.t);
}
type Run = {
  left: Float64Array;
  triggered: number;
  refused: number;
  events: EngineEvent[];
  bus: ThunderBus;
};
/** Drives a bus like the engine does: strikes are offered a block ahead of their flash frame. */
function drive(
  bus: ThunderBus,
  scene: ThunderScene,
  candidates: Timed[],
  seconds: number,
  each?: (frame: number) => void,
): Run {
  const frames = Math.round(seconds * sr);
  const left = new Float64Array(frames);
  const events: EngineEvent[] = [];
  let next = 0,
    triggered = 0,
    refused = 0;
  for (let frame = 0; frame < frames; frame += BLOCK) {
    while (
      next < candidates.length &&
      candidates[next].t * sr < frame + BLOCK
    ) {
      const c = candidates[next++];
      if (
        bus.trigger(c, scene, Math.max(frame, Math.round(c.t * sr)), 1, [], 0)
      )
        triggered++;
      else refused++;
    }
    bus.render(frame, 0, BLOCK, 1);
    left.set(bus.left, frame);
    each?.(frame);
    if (frame % sr === 0) bus.drain(events);
  }
  bus.drain(events);
  return { left, triggered, refused, events, bus };
}
function maxJump(x: Float64Array) {
  let m = 0;
  for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1]));
  return m;
}

test("stealing adds no clicks: dense near strikes at 60/min versus no stealing", () => {
  const scene = thunderScene(60, 0.1, 1.5);
  const candidates = stream(scene, 40);
  expect(candidates.length).toBeGreaterThan(30);
  const stolen = drive(new ThunderBus(sr, false), scene, candidates, 40);
  const free = drive(new ThunderBus(sr, false, 88, 64), scene, candidates, 40);
  expect(stolen.bus.stats.stolen).toBeGreaterThan(0);
  expect(free.bus.stats.stolen).toBe(0);
  const a = maxJump(stolen.left),
    b = maxJump(free.left);
  console.info(
    `Steals ${stolen.bus.stats.stolen}; max jump ${a.toFixed(4)} stolen, ${b.toFixed(4)} unstolen`,
  );
  expect(a <= 1.5 * b || a < 0.05).toBe(true);
});

test("a stolen voice fades monotonically over FADE_SEC and returns to the pool", () => {
  const scene = thunderScene(60, 0.3, 0);
  const bus = new ThunderBus(sr, false, 12, 1);
  expect(bus.rampLength).toBe(Math.round(FADE_SEC * sr));
  expect(bus.ramp[0]).toBe(1);
  expect(bus.ramp[bus.rampLength]).toBeCloseTo(0, 12);
  for (let i = 1; i <= bus.rampLength; i++)
    expect(bus.ramp[i]).toBeLessThanOrEqual(bus.ramp[i - 1]);
  const c = (seed: number): LightningCandidate => ({
    u: 0,
    z: 0,
    beta: 1,
    bearing: 0,
    strokes: 1,
    seed,
  });
  bus.trigger(c(1), scene, 0, 1, [], 0);
  bus.trigger(c(1), scene, 2000, 1, [], 0);
  expect(bus.stats.pending).toBe(2);
  let frame = 0;
  while (bus.stats.started < 1) {
    bus.render(frame, 0, 1, 1);
    frame++;
  }
  const first = bus.voices().active[0];
  while (bus.stats.started < 2) {
    bus.render(frame, 0, BLOCK, 1);
    frame += BLOCK;
  }
  expect(bus.stats.stolen).toBe(1);
  expect(bus.voices().fading).toEqual([first]);
  const before = bus.stats;
  expect(before.fading).toBe(1);
  expect(before.free).toBe(12 - 2);
  // The voice gain follows the ramp: strictly the stored raised cosine, never rising.
  let last = Infinity;
  for (let n = 0; first.fadeAge < bus.rampLength && n < 100; n++) {
    const gain = bus.ramp[first.fadeAge];
    expect(gain).toBeLessThanOrEqual(last);
    last = gain;
    bus.render(frame, 0, BLOCK, 1);
    frame += BLOCK;
  }
  expect(bus.voices().fading).toEqual([]);
  expect(bus.stats.fading).toBe(0);
  expect(bus.stats.free).toBe(12 - 1);
  expect(last).toBeGreaterThan(0);
  expect(bus.ramp[bus.rampLength - 1]).toBeLessThan(1e-3);
});

test("the quietest voice is stolen, the oldest on a tie", () => {
  const scene = thunderScene(60, 0.3, 0);
  const candidate = (seed: number): LightningCandidate => ({
    u: 0,
    z: 0,
    beta: 1,
    bearing: 0,
    strokes: 1,
    seed,
  });
  for (const quietest of [0, 3, 7, null]) {
    const bus = new ThunderBus(sr, false, 20, MAX_ACTIVE);
    for (let i = 0; i < MAX_ACTIVE + 1; i++)
      bus.trigger(candidate(1), scene, i * 3000, 1, [], 0);
    let frame = 0;
    // Run to the instant before the ninth onset, then set the loudness of each voice.
    while (bus.stats.started < MAX_ACTIVE) {
      const n = Math.max(1, Math.min(BLOCK, bus.nextWake - frame));
      bus.render(frame, 0, n, 1);
      frame += n;
    }
    const active = bus.voices().active;
    expect(active.length).toBe(MAX_ACTIVE);
    const ages = active.map((v) => v.age);
    expect(new Set(ages).size).toBe(MAX_ACTIVE);
    active.forEach((voice, j) => {
      Object.defineProperty(voice, "loudness", {
        get: () => (quietest === null ? 1 : j === quietest ? 0.1 : 1 + j),
      });
    });
    while (bus.stats.started < MAX_ACTIVE + 1) {
      const n = Math.max(1, Math.min(BLOCK, bus.nextWake - frame));
      bus.render(frame, 0, n, 1);
      frame += n;
    }
    const oldest = active.reduce((a, b) => (b.age > a.age ? b : a));
    const expected = quietest === null ? oldest : active[quietest];
    expect(bus.voices().fading).toEqual([expected]);
    expect(bus.voices().active.length).toBe(MAX_ACTIVE);
    expect(bus.stats.stolen).toBe(1);
  }
});

test("active voices never exceed 8 and pool, pending and ring sizes stay constant", () => {
  const scene = thunderScene(60, 0.2, 1.5);
  const candidates = stream(scene, 40);
  const bus = new ThunderBus(sr, false);
  const total = bus.stats.free;
  let peak = 0;
  const run = drive(bus, scene, candidates, 40, () => {
    const s = bus.stats;
    peak = Math.max(peak, s.active);
    expect(s.active).toBeLessThanOrEqual(MAX_ACTIVE);
    expect(s.free + s.active + s.fading + s.pending).toBe(total);
    expect(s.pendingSlots).toBe(64);
    expect(s.eventSlots).toBe(128);
  });
  expect(total).toBe(64 + MAX_ACTIVE + 16);
  expect(peak).toBe(MAX_ACTIVE);
  expect(run.refused).toBe(0);
});

test("every accepted strike at 60/min sounds and is announced exactly once", () => {
  const scene = thunderScene(60, 0.3, 1);
  const seconds = 180;
  const candidates = stream(scene, seconds);
  expect(candidates.length).toBeGreaterThan(120);
  const run = drive(new ThunderBus(sr, true), scene, candidates, seconds + 10);
  const lightning = run.events.filter((e) => e.type === "lightning");
  expect(run.refused).toBe(0);
  expect(run.triggered).toBe(candidates.length);
  expect(lightning.length).toBe(candidates.length);
  expect(run.bus.stats.started).toBe(candidates.length);
  expect(run.bus.stats.stolen).toBeGreaterThan(0);
  expect(run.bus.stats.pending).toBe(0);
  // One event per flash frame, in flash order.
  const frames = lightning.map((e) => (e as { frame: number }).frame);
  expect(frames).toEqual(
    candidates.map((c) => Math.round(c.t * sr)).sort((a, b) => a - b),
  );
});

test("the distance of a strike does not depend on the rate", () => {
  const events = (rate: number) => {
    const scene = thunderScene(rate, 1, 1.5);
    const c = stream(scene, 120);
    return {
      c,
      events: drive(new ThunderBus(sr, true), scene, c, 125).events.filter(
        (e) => e.type === "lightning",
      ) as { frame: number; distM: number }[],
    };
  };
  const low = events(12),
    high = events(60);
  expect(high.events.length).toBeGreaterThan(low.events.length);
  const distances = new Map(high.events.map((e) => [e.frame, e.distM]));
  expect(low.events.length).toBeGreaterThan(5);
  for (const e of low.events) expect(distances.get(e.frame)).toBe(e.distM);
  const spread = high.events.map((e) => e.distM);
  expect(Math.max(...spread) / Math.min(...spread)).toBeGreaterThan(30);
  expect(Math.min(...spread)).toBeGreaterThanOrEqual(100);
});

test.each([0, 1, 2] as const)(
  "tier %i: eight voices at the rate cap stay far below the block budget",
  (quality) => {
    const budget = (BLOCK / sr) * 1000;
    const worst: number[] = [];
    for (let run = 0; run < 3; run++) {
      const engine = new Engine({ sampleRate: sr, seed: 5, quality });
      const scene = createDefaultScene(5);
      scene.thunder.rate = 60;
      scene.thunder.distance = 0.3;
      scene.thunder.spread = 0;
      engine.setScene(scene, 0);
      for (let i = 0; i < MAX_ACTIVE; i++)
        expect(
          engine.triggerStrike(
            { u: 0, z: 0, beta: 1, bearing: 0, strokes: 3, seed: 20 + i },
            0.01 * i,
          ),
        ).toBe(true);
      const bus = (engine as unknown as { thunder: ThunderBus }).thunder;
      const left = new Float32Array(BLOCK);
      const right = new Float32Array(BLOCK);
      let max = 0,
        active = 0;
      for (let frame = 0; frame < 5 * sr; frame += BLOCK) {
        const t0 = performance.now();
        engine.render(left, right, BLOCK);
        const ms = performance.now() - t0;
        active = Math.max(active, bus.stats.active);
        if (frame > 1.5 * sr && frame < 4 * sr) max = Math.max(max, ms);
      }
      expect(active).toBe(MAX_ACTIVE);
      worst.push(max);
    }
    worst.sort((a, b) => a - b);
    console.info(
      `Tier ${quality}, 8 voices: worst block ${worst.map((w) => w.toFixed(3)).join(", ")} ms (budget ${budget.toFixed(2)} ms)`,
    );
    expect(worst[1]).toBeLessThan(0.3 * budget);
  },
);

test("a dense 60/min storm stays under the limiter ceiling and the loudness bound", () => {
  const r = denseStorm(60, 60, 2);
  console.info(
    `Dense storm: ${r.accepted} strikes, peak ${r.peakDb.toFixed(2)} dBFS, mean ${r.meanLufs.toFixed(1)} LUFS, p5-p95 ${r.range.toFixed(2)} LU`,
  );
  expect(r.accepted).toBeGreaterThan(45);
  expect(r.peakDb).toBeLessThanOrEqual(-0.5);
  expect(r.meanLufs).toBeGreaterThan(-20);
  expect(r.meanLufs).toBeLessThan(-10);
  expect(r.range).toBeLessThanOrEqual(3);
  expect(r.change10s).toBeLessThanOrEqual(1.5);
});

test("the polyphony trim eases down above three voices and returns to unity", () => {
  const scene = thunderScene(60, 0.3, 0);
  const bus = new ThunderBus(sr, false);
  expect(bus.trim).toBe(1);
  for (let i = 0; i < MAX_ACTIVE; i++)
    bus.trigger(
      { u: 0, z: 0, beta: 1, bearing: 0, strokes: 1, seed: 1 },
      scene,
      i * 100,
      1,
      [],
      0,
    );
  let min = 1;
  for (let frame = 0; frame < 30 * sr; frame += BLOCK) {
    bus.render(frame, 0, BLOCK, 1);
    min = Math.min(min, bus.trim);
  }
  expect(min).toBeLessThan(1);
  expect(min).toBeGreaterThanOrEqual(Math.sqrt(3 / MAX_ACTIVE) - 1e-9);
  expect(bus.trim).toBe(1);
});
