import { expect, test } from "bun:test";
import { FireGovernor, initialFireTier } from "./governor";

function feed(q: FireGovernor, times: number[], windows: number, auto = true) {
  for (let i = 0; i < windows; i++) for (const ms of times) q.sample(ms, auto);
}
const slow = Array<number>(25).fill(40);
const onBudget = Array<number>(40).fill(25);

test("fire keeps a healthy p95, isolated spikes and fixed quality at the starting tier", () => {
  for (const tier of [1, 2] as const) {
    const q = new FireGovernor();
    q.settle(tier);
    feed(q, onBudget, 100);
    feed(q, [...Array<number>(48).fill(20), 40], 100);
    feed(q, slow, 100, false);
    expect(q.stats.step).toBe(0);
    expect(q.stats.tier).toBe(tier);
  }
});

test("three consecutive slow tails trigger one cut even with a healthy median", () => {
  const q = new FireGovernor();
  const tail = [...Array<number>(42).fill(20), 40, 40, 40, 40];
  feed(q, onBudget, 4);
  for (let i = 0; i < 10; i++) {
    feed(q, tail, 2);
    feed(q, onBudget, 1);
  }
  expect(q.stats.step).toBe(0);
  feed(q, tail, 3);
  expect(q.stats.step).toBe(1);
  expect(q.stats.frameMsP95).toBe(40);
  expect(q.stats.resolutionScale).toBe(0.5);
  feed(q, onBudget, 100);
  expect(q.stats.step).toBe(1);
});

test("warmup and resume discard accumulated pressure without restoring quality", () => {
  const q = new FireGovernor();
  feed(q, slow, 3);
  expect(q.stats.step).toBe(0);
  feed(q, slow, 3);
  expect(q.stats.step).toBe(1);
  feed(q, slow, 2);
  q.reset();
  feed(q, slow, 3);
  expect(q.stats.step).toBe(1);
});

test("fire descends once per sustained overload, holds 30 fps and finally stops", () => {
  for (const tier of [1, 2] as const) {
    const q = new FireGovernor();
    q.settle(tier);
    feed(q, onBudget, 4);
    for (let step = 1; step <= 6; step++) {
      feed(q, slow, 2);
      expect(q.stats.step).toBe(step - 1);
      feed(q, slow, 1);
      expect(q.stats.step).toBe(step);
      expect(q.stats.tier).toBe(step < 5 ? tier : 1);
    }
    feed(q, [1000 / 30], 1000);
    // A 75 Hz display renders every third refresh at the cap.
    for (let i = 0; i < 250; i++) q.sample(40, true, 1000 / 75);
    expect(q.stats.step).toBe(6);
    feed(q, slow, 4);
    expect(q.stats.step).toBe(7);
    expect(q.stats.tier).toBe(0);
    feed(q, onBudget, 100);
    expect(q.stats.step).toBe(7);
  }
});

test("compact fire views start in tier one and explicit tiers retain their scales", () => {
  expect(initialFireTier(390)).toBe(1);
  expect(initialFireTier(600)).toBe(1);
  expect(initialFireTier(601)).toBe(2);
  expect(initialFireTier(1280)).toBe(2);
  const q = new FireGovernor();
  for (const [tier, scale] of [
    [0, 0],
    [1, 0.5],
    [2, 1],
  ] as const) {
    q.settle(tier);
    expect(q.stats.resolutionScale).toBe(scale);
  }
});
