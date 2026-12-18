// The flash limiter merges instead of dropping, so the three-per-second cap holds at 60 strikes/min.
/// <reference types="bun" />
import { expect, test } from "bun:test";
import {
  createDefaultScene,
  director,
  directorSlice,
  type LightningCandidate,
} from "@hold-please/scene";
import { Rng } from "../../../../packages/engine/src/dsp/rng";
import { acceptStrike } from "../../../../packages/engine/src/thunder/strike";
import { Flashes } from "./flash";

function drive(times: number[], lead: number) {
  const f = new Flashes();
  const seen = new Set<number>();
  const results = { added: 0, merged: 0, dropped: 0 };
  let peak = 0;
  for (const t of times) {
    results[
      f.add(t, 1, t - lead, {
        distM: 2000,
        bearing: 0,
        flashSeed: 1,
        strokes: 3,
      })
    ]++;
    for (const o of f.onsets) seen.add(o);
    for (let k = 0; k < 8; k++)
      peak = Math.max(peak, f.value(t - lead + k * 0.05, false));
  }
  return { onsets: [...seen].sort((a, b) => a - b), results, peak };
}
function maxPerSecond(onsets: number[]) {
  let max = 0;
  for (let i = 0, j = 0; i < onsets.length; i++) {
    while (onsets[i] - onsets[j] > 1) j++;
    max = Math.max(max, i - j + 1);
  }
  return max;
}

test("at 60 strikes/min over five minutes onsets stay at three per second and no strike is dropped", () => {
  const scene = createDefaultScene(7);
  scene.thunder.rate = 60;
  scene.rain.intensity = 1;
  const candidates = director(directorSlice(scene), 0, 300).events.filter(
    (e): e is LightningCandidate & { t: number } => e.type === "lightning",
  );
  const times = candidates
    .filter((c) => acceptStrike(c, scene as never, 1))
    .map((c) => c.t);
  expect(times.length).toBeGreaterThan(150);
  for (const lead of [0.05, 0.25]) {
    const { onsets, results, peak } = drive(times, lead);
    expect(results.dropped).toBe(0);
    expect(results.added + results.merged).toBe(times.length);
    expect(maxPerSecond(onsets)).toBeLessThanOrEqual(3);
    expect(peak).toBeLessThanOrEqual(1);
  }
});

test("a dense Poisson burst of 4 strikes per second merges into at most three flashes per second", () => {
  const rng = new Rng(12345);
  const rnd = () => rng.uniform();
  const times: number[] = [];
  for (let t = 0; t < 300; ) {
    t += -Math.log(1 - rnd()) / 4;
    times.push(t);
  }
  const { onsets, results, peak } = drive(times, 0.1);
  expect(results.dropped).toBe(0);
  expect(results.merged).toBeGreaterThan(times.length / 4);
  expect(maxPerSecond(onsets)).toBeLessThanOrEqual(3);
  expect(peak).toBeLessThanOrEqual(1);
});

test("merging never steps the brightness after the peak, and stretches the decay", () => {
  const f = new Flashes();
  f.add(0, 0.8, 0);
  let last = f.value(0.2, false);
  f.add(0.2, 1, 0.2);
  const v = f.value(0.2, false);
  expect(Math.abs(v - last)).toBeLessThan(1e-9);
  last = v;
  for (let ms = 201; ms < 700; ms++) {
    const now = f.value(ms / 1000, false);
    expect(now).toBeLessThanOrEqual(last + 1e-12);
    expect(Math.abs(now - last)).toBeLessThan(0.1);
    last = now;
  }
  const g = new Flashes();
  g.add(0, 0.8, 0);
  expect(g.value(0.38, false)).toBeLessThan(f.value(0.38, false));
});

test("merging before the peak takes the stronger strength with a small capped boost", () => {
  const f = new Flashes();
  f.add(1, 0.5, 0.995);
  f.add(1.1, 0.6, 0.995);
  expect(f.value(1.01, false)).toBeCloseTo(0.6 + 0.15 * 0.5, 6);
  const g = new Flashes();
  g.add(1, 1, 0.995);
  g.add(1.1, 1, 0.995);
  expect(g.value(1.01, false)).toBe(1);
});

test("a flash that already ended still holds its onset slot", () => {
  const flashes = new Flashes();
  const results = [0, 0.3, 0.6, 0.9].map((t) => flashes.add(t, 0.5, t));
  expect(results).toEqual(["added", "dropped", "added", "dropped"]);
});
