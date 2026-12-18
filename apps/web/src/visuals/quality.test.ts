import { expect, test } from "bun:test";
import { QualityController } from "./quality";

const MIN = 60000;
const STEP = 120000;
// Feeds frames of the given duration and records every tier change with its time.
function run(q: QualityController, auto: boolean) {
  const changes: { at: number; tier: number }[] = [];
  let at = 0;
  return {
    changes,
    feed(ms: number, seconds: number, every = 0, spike = 0) {
      const end = at + seconds * 1000;
      for (let n = 0; at < end; n++) {
        const frame = every && n % every === 0 ? spike : ms;
        const before = q.stats.tier;
        q.sample(frame, auto);
        at += frame;
        if (q.stats.tier !== before) changes.push({ at, tier: q.stats.tier });
      }
    },
  };
}

test("a healthy session never changes tier, at 60 Hz or 120 Hz", () => {
  for (const ms of [16.7, 8.3]) {
    const q = new QualityController();
    const r = run(q, true);
    r.feed(ms, 3600);
    expect(r.changes).toEqual([]);
  }
});
test("isolated jank with a healthy median does not step down", () => {
  const q = new QualityController();
  const r = run(q, true);
  r.feed(16.7, 1800, 10, 120);
  expect(r.changes).toEqual([]);
});
test("slow and fast windows that alternate never step down or up", () => {
  const q = new QualityController();
  const r = run(q, true);
  for (let i = 0; i < 600; i++) {
    r.feed(40, 4);
    r.feed(8, 4);
  }
  expect(r.changes).toEqual([]);
});
test("startup and resume stalls are ignored", () => {
  const q = new QualityController();
  const r = run(q, true);
  r.feed(60, 3.9);
  r.feed(16.7, 120);
  expect(r.changes).toEqual([]);
  q.reset();
  r.feed(60, 3.9);
  r.feed(16.7, 60);
  expect(r.changes).toEqual([]);
});
test("sustained overload steps down one tier at a time, after a minute and then two minutes apart, and then stays", () => {
  const q = new QualityController();
  const r = run(q, true);
  r.feed(40, 600);
  expect(r.changes.map((c) => c.tier)).toEqual([1, 0]);
  expect(r.changes[0].at).toBeGreaterThanOrEqual(MIN);
  expect(r.changes[1].at - r.changes[0].at).toBeGreaterThanOrEqual(STEP);
  r.feed(8, 3600);
  expect(q.stats.tier).toBe(0);
  expect(r.changes).toHaveLength(2);
});
test("recovery after a step-down never steps up", () => {
  const q = new QualityController();
  const r = run(q, true);
  r.feed(40, 90);
  expect(q.stats.tier).toBe(1);
  r.feed(5, 7200);
  expect(r.changes.map((c) => c.tier)).toEqual([1]);
});
test("random timing only ever moves tiers down, two minutes apart", () => {
  let seed = 7;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let run_ = 0; run_ < 20; run_++) {
    const q = new QualityController();
    const r = run(q, true);
    for (let i = 0; i < 500; i++) r.feed(5 + rand() * 50, 2 + rand() * 30);
    const tiers = r.changes.map((c) => c.tier);
    expect(tiers.length).toBeLessThanOrEqual(2);
    expect(tiers).toEqual([1, 0].slice(0, tiers.length));
    for (let i = 1; i < r.changes.length; i++)
      expect(r.changes[i].at - r.changes[i - 1].at).toBeGreaterThanOrEqual(
        STEP,
      );
  }
});
test("manual quality is never changed by timing", () => {
  const q = new QualityController();
  q.settle(2);
  const r = run(q, false);
  r.feed(80, 3600);
  expect(r.changes).toEqual([]);
  expect(q.stats.tier).toBe(2);
  const low = new QualityController();
  low.settle(0);
  run(low, false).feed(5, 3600);
  expect(low.stats.tier).toBe(0);
});
