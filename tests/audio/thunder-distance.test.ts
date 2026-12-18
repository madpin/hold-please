// Per-strike thunder distance: spread quantiles, folding, delay, tone, level and mixed storms.
import { expect, test } from "bun:test";
import { Engine, type EngineEvent } from "../../packages/engine/src";
import { Rng } from "../../packages/engine/src/dsp/rng";
import {
  resolveStrike,
  type ThunderScene,
} from "../../packages/engine/src/thunder/strike";
import { ThunderVoice } from "../../packages/engine/src/thunder/voice";
import {
  clampScene,
  createDefaultScene,
  DIRECTOR_VERSION,
  MIN_RANGE_RATIO,
  PARAMS,
  type TimelineChunk,
  thunderParamsFromRange,
  thunderRangeKm,
} from "../../packages/scene/src";
import { centroid } from "../../tools/audio-analysis";

const base: ThunderScene = {
  rain: { intensity: 0.6 },
  env: { temperature: 20 },
  thunder: {
    distance: 3,
    rate: 2,
    power: 0.6,
    spread: 0,
    roll: 0.5,
    delayMode: "realistic",
  },
};
const candidate = {
  u: 0.1,
  z: 0,
  beta: 0.65,
  bearing: 0.7,
  strokes: 2,
  seed: 2,
};
const withThunder = (
  patch: Partial<ThunderScene["thunder"]>,
): ThunderScene => ({ ...base, thunder: { ...base.thunder, ...patch } });
const distM = (z: number, patch: Partial<ThunderScene["thunder"]>, tdist = 1) =>
  resolveStrike({ ...candidate, z }, withThunder(patch), tdist).distM;
const quantile = (sorted: number[], p: number) =>
  sorted[Math.floor(p * (sorted.length - 1))];

test("5th to 95th percentile of strike distance follows the spread range", () => {
  for (const spread of [0, 0.5, 1, 1.6]) {
    const rng = new Rng(7);
    const d = Array.from({ length: 3000 }, () =>
      distM(rng.normal(), { spread }),
    ).sort((a, b) => a - b);
    const range = thunderRangeKm(3, spread);
    expect(Math.abs(quantile(d, 0.05) / 1000 / range.nearKm - 1)).toBeLessThan(
      0.1,
    );
    expect(Math.abs(quantile(d, 0.95) / 1000 / range.farKm - 1)).toBeLessThan(
      0.1,
    );
    expect(Math.abs(quantile(d, 0.5) / 3000 - 1)).toBeLessThan(0.1);
  }
});
test("spread 0 keeps 90% of strikes within a 2.3x band around the median", () => {
  const rng = new Rng(8);
  const d = Array.from({ length: 3000 }, () =>
    distM(rng.normal(), { spread: 0 }),
  ).sort((a, b) => a - b);
  expect(quantile(d, 0.95) / quantile(d, 0.05)).toBeLessThan(
    1.1 * MIN_RANGE_RATIO,
  );
  expect(quantile(d, 0.95) / quantile(d, 0.05)).toBeGreaterThan(
    0.9 * MIN_RANGE_RATIO,
  );
});
test("folding leaves in-range distances alone and keeps the rest within 100 m to 40 km", () => {
  const rng = new Rng(9);
  let folded = 0;
  for (let i = 0; i < 4000; i++) {
    const z = 4 * rng.normal();
    const distance = PARAMS.thunder.distance.min + 39.9 * rng.uniform();
    const spread = 3.2 * rng.uniform();
    const tdist = 0.25 + 3.75 * rng.uniform();
    const raw = distance * 1000 * tdist * Math.exp((0.25 + 0.5 * spread) * z);
    const d = distM(z, { distance, spread }, tdist);
    expect(d).toBeGreaterThanOrEqual(100 * (1 - 1e-9));
    expect(d).toBeLessThanOrEqual(40000 * (1 + 1e-9));
    if (raw >= 100 && raw <= 40000) expect(d / raw).toBeCloseTo(1, 5);
    else folded++;
  }
  expect(folded).toBeGreaterThan(200);
});
test("scenes with spread 0 to 1 resolve the same distances as before the wider range", () => {
  const old = (z: number, distance: number, spread: number, tdist: number) =>
    Math.min(
      40000,
      Math.max(
        100,
        distance * 1000 * tdist * Math.exp((0.25 + 0.5 * spread) * z),
      ),
    );
  for (const distance of [1, 3, 8])
    for (const spread of [0, 0.25, 0.5, 1])
      for (let z = -2.5; z <= 2.5; z += 0.25)
        for (const tdist of [0.5, 1]) {
          const raw =
            distance * 1000 * tdist * Math.exp((0.25 + 0.5 * spread) * z);
          if (raw >= 100 && raw <= 40000)
            expect(distM(z, { distance, spread }, tdist) / raw).toBeCloseTo(
              1,
              5,
            );
        }
});
test("each strike's first arrival, tone, level and crack depend on its own distance", () => {
  let last = { hz: Infinity, fc: Infinity, level: Infinity, m: 0 };
  for (const z of [-2, -1, 0, 1, 2]) {
    for (const delayMode of ["realistic", "compressed"] as const) {
      const s = resolveStrike(
        { ...candidate, z },
        withThunder({ spread: 1.6, delayMode }),
      );
      const c = delayMode === "compressed" ? 4 * s.c : s.c;
      expect(s.delaySec).toBeCloseTo(s.plan.min / c, 9);
      expect(s.plan.min / s.distM).toBeGreaterThan(0.5);
      expect(s.plan.min / s.distM).toBeLessThan(1.5);
    }
    const s = resolveStrike({ ...candidate, z }, withThunder({ spread: 1.6 }));
    expect(s.distM).toBeGreaterThan(last.m);
    expect(s.fc).toBeLessThan(last.fc);
    expect(s.level).toBeLessThan(last.level);
    expect(s.crackShare > 0).toBe(s.distM < 3000);
    const v = new ThunderVoice(48000);
    v.prepare(s, 0.5, 0.6, false);
    const samples = Float32Array.from(
      { length: Math.round(s.plan.duration * 48000) },
      () => v.next(),
    );
    const hz = centroid(samples, samples, 48000);
    expect(hz).toBeLessThan(last.hz);
    last = { hz, fc: s.fc, level: s.level, m: s.distM };
  }
});
test("the scene clamps spread to 0 to 3.2 and the range helpers round trip", () => {
  const scene = createDefaultScene(1);
  const set = (spread: number) =>
    clampScene({ ...scene, thunder: { ...scene.thunder, spread } }).thunder
      .spread;
  expect(set(5)).toBe(3.2);
  expect(set(-1)).toBe(0);
  expect(set(2.7)).toBe(2.7);
  for (const [distance, spread] of [
    [3, 0],
    [3, 0.3],
    [2, 1],
    [5, 1.6],
    [1.5, 0.8],
  ]) {
    const { nearKm, farKm } = thunderRangeKm(distance, spread);
    const back = thunderParamsFromRange(nearKm, farKm);
    expect(back.distance).toBeCloseTo(distance, 9);
    expect(back.spread).toBeCloseTo(spread, 9);
  }
  expect(thunderParamsFromRange(10, 1).distance).toBe(
    thunderParamsFromRange(1, 10).distance,
  );
  expect(thunderParamsFromRange(1, 1.0001).spread).toBe(0);
  const same = thunderParamsFromRange(100, 100);
  expect(same.distance).toBe(40);
  expect(same.spread).toBe(0);
  expect(thunderParamsFromRange(0.001, 0.002).distance).toBe(0.1);
  expect(thunderParamsFromRange(0.001, 1e6).spread).toBeGreaterThan(3);
  expect(thunderParamsFromRange(0.001, 1e6).spread).toBeLessThanOrEqual(3.2);
});
test("a zero, negative or infinite strike distance still resolves to a finite distance", () => {
  for (const tdist of [0, -1, Infinity, NaN]) {
    const d = distM(1, {}, tdist);
    expect(Number.isFinite(d)).toBe(true);
    expect(d).toBeGreaterThanOrEqual(100);
    expect(d).toBeLessThanOrEqual(40000);
  }
  expect(distM(0, {}, 0)).toBe(100);
});
test("a wide-spread storm emits strikes both under 1 km and over 8 km", () => {
  const rate = 24000;
  const rng = new Rng(11);
  const engine = new Engine({ seed: 5, sampleRate: rate, startSec: 0 });
  engine.setParams(
    { thunder: { rate: 12, distance: 3, spread: 1.6, power: 0.4 } },
    0,
  );
  const events: TimelineChunk["events"] = [];
  for (let i = 0; i < 40; i++)
    events.push({
      type: "lightning",
      t: 1 + i,
      seed: rng.uint32(),
      z: rng.normal(),
      u: 0,
      beta: 0.5,
      bearing: 0,
      strokes: 1,
    });
  engine.pushTimeline({
    v: 1,
    dv: DIRECTOR_VERSION,
    sliceHash: "wide",
    seed: 5,
    t0: 0,
    t1: 45,
    curves: {
      intensity: [
        [0, 1],
        [45, 1],
      ],
    },
    events,
  });
  const left = new Float32Array(rate);
  const right = new Float32Array(rate);
  const seen: EngineEvent[] = [];
  for (let sec = 0; sec < 42; sec++) {
    engine.render(left, right, rate);
    engine.drainEvents(seen);
  }
  const d = seen.flatMap((e) => (e.type === "lightning" ? [e.distM] : []));
  expect(d.length).toBeGreaterThan(30);
  expect(d.filter((x) => x < 1000).length).toBeGreaterThan(3);
  expect(d.filter((x) => x > 8000).length).toBeGreaterThan(3);
});
