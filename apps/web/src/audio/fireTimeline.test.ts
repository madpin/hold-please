// Fire timeline tests: one-ahead prefetch, start positions, lifecycle edits and the curve sampler.
/// <reference types="bun" />
import { expect, test } from "bun:test";
import { mock } from "node:test";
import {
  FIRE_PRESETS,
  type FireParams,
  type FireTimelineChunk,
  fireDirector,
  fireSlice,
  fireSliceHash,
  PRESETS,
} from "@hold-please/scene";
import {
  FIRE_LEAD_SECONDS,
  FirePlayback,
  sampleBurnCurve,
  sampleFireCurve,
} from "./fireTimeline";

const [hearth] = FIRE_PRESETS["fire/wood-hearth"].layers;
const params = hearth.params as FireParams;
const seed = FIRE_PRESETS["fire/wood-hearth"].seed;

test("chunks are prefetched one ahead with a 60 s lead", () => {
  const sent: FireTimelineChunk[] = [];
  const playback = new FirePlayback(seed, params, (c) => sent.push(c));
  expect(playback.initialChunk().t0).toBe(0);
  playback.advance(300 - FIRE_LEAD_SECONDS - 1);
  expect(sent).toEqual([]);
  playback.advance(300 - FIRE_LEAD_SECONDS);
  expect(sent.map((c) => c.t0)).toEqual([300]);
  playback.advance(320);
  playback.advance(540);
  expect(sent.map((c) => c.t0)).toEqual([300, 600]);
  expect(sent[1]).toEqual(fireDirector(fireSlice(seed, params), 600, 300));
});

test("a player starting at 3600 s gets exactly the chunks a player from 0 has there", () => {
  const fromZero: FireTimelineChunk[] = [];
  const zero = new FirePlayback(seed, params, (c) => fromZero.push(c));
  fromZero.push(zero.initialChunk());
  for (let t = 0; t <= 3900; t++) zero.advance(t);

  const fromSeek: FireTimelineChunk[] = [];
  const seek = new FirePlayback(seed, params, (c) => fromSeek.push(c), 3600);
  fromSeek.push(seek.initialChunk());
  for (let t = 3600; t <= 3900; t++) seek.advance(t);

  const later = fromZero.filter((c) => c.t0 >= 3600);
  expect(fromSeek).toEqual(later);
  expect(fromSeek.map((c) => c.t0)).toEqual([3600, 3900]);
  const seekCurve = sampleFireCurve(seed, params, 0.1, 1, "burn", 3600);
  const zeroCurve = sampleFireCurve(seed, params, 1.1, 1, "burn", 0);
  const span = ([t]: [number, number]) => t >= 3600 && t <= 3900;
  expect(seekCurve.filter(span)).toHaveLength(301);
  expect(seekCurve.filter(span)).toEqual(zeroCurve.filter(span));
});

test("only lifecycle edits re-send the loaded chunks, after the debounce", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const sent: FireTimelineChunk[] = [];
    const playback = new FirePlayback(seed, params, (c) => sent.push(c));
    playback.initialChunk();
    playback.advance(250);
    expect(sent.map((c) => c.t0)).toEqual([300]);

    playback.update({ ...params, fire: { ...params.fire, intensity: 0.2 } });
    mock.timers.tick(1000);
    expect(sent).toHaveLength(1);

    const arcMin = params.life.arcMin + 7;
    const edited = { ...params, life: { ...params.life, arcMin } };
    playback.update(edited);
    mock.timers.tick(399);
    expect(sent).toHaveLength(1);
    mock.timers.tick(1);
    const hash = fireSliceHash(fireSlice(seed, edited));
    expect(sent.slice(1).map((c) => [c.t0, c.sliceHash])).toEqual([
      [0, hash],
      [300, hash],
    ]);
  } finally {
    mock.timers.reset();
  }
});

test("the curve sampler follows the director chunks at the requested step", () => {
  const curve = sampleFireCurve(seed, params, 2, 60);
  expect(curve).toHaveLength(121);
  expect(curve[0][0]).toBe(0);
  expect(curve[120][0]).toBe(7200);
  const chunk = fireDirector(fireSlice(seed, params), 600, 300);
  const burn = chunk.curves.burn ?? [];
  for (const [t, value] of curve.filter(([t]) => t >= 600 && t < 900)) {
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
    const point = burn.find(([pt]) => pt === t);
    if (point) expect(value).toBe(point[1]);
  }
  expect(sampleFireCurve(seed, params, 0)).toEqual([]);
});

test("the burn sampler returns burn and the director events of each step", () => {
  const mix = FIRE_PRESETS["fire/wood-hearth"];
  const samples = sampleBurnCurve(mix, 2, 60);
  expect(samples).toHaveLength(121);
  const curve = sampleFireCurve(seed, params, 2, 60);
  expect(samples.map((s) => [s.t, s.burn])).toEqual(curve);
  expect(sampleBurnCurve({ seed, params }, 2, 60)).toEqual(samples);
  const all = [];
  for (let from = 0; from < 7200; from += 300)
    all.push(...fireDirector(fireSlice(seed, params), from, 300).events);
  const wanted = all.filter((e) => e.t < 7200);
  const sampled = samples.flatMap((s) => s.events);
  expect(sampled).toEqual(wanted);
  for (const s of samples)
    for (const e of s.events) {
      expect(e.t).toBeGreaterThanOrEqual(s.t);
      expect(e.t).toBeLessThan(s.t + 60);
    }
  expect(sampleBurnCurve(PRESETS["window-storm"], 2)).toEqual([]);
});
