// Stream chunk lookahead, shared cache reuse and recovery.
import { expect, spyOn, test } from "bun:test";
import { mock } from "node:test";
import {
  createDefaultScene,
  DIRECTOR_VERSION,
  director,
  directorSlice,
  type TimelineChunk,
} from "@hold-please/scene";
import { TimelineCache } from "../director-timeline";
import { DirectorEventSource } from "./events";

const scene = createDefaultScene(42);
const slice = directorSlice(scene);
const dv = DIRECTOR_VERSION;

test("prefetch follows scene time and reuses an existing cache entry", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const cache = new TimelineCache();
    const cached = cache.get(slice, dv, 600, 300);
    const load = spyOn(cache, "get");
    const start = 470.25;
    const source = new DirectorEventSource(scene, start, cache);
    const chunks: TimelineChunk[] = [];
    const sink = { pushTimeline: (chunk: TimelineChunk) => chunks.push(chunk) };
    source.feed(start, start + 0.1, sink);
    setTimeout(() => source.feed(539.8, 539.9, sink), 69_650);
    setTimeout(() => source.feed(539.9, 540, sink), 69_750);
    mock.timers.tick(69_749);
    expect(chunks.map((chunk) => chunk.t0)).toEqual([300]);
    mock.timers.tick(1);
    expect(chunks[1]).toBe(cached.chunk);
    source.feed(540, 540.1, sink);
    expect(load).toHaveBeenCalledTimes(2);
    source.feed(1200.5, 1200.6, sink);
    expect(chunks.map((chunk) => chunk.t0)).toEqual([300, 600, 1200]);
  } finally {
    mock.timers.reset();
  }
});

test("rebuilds chunks with the wrong identity or failed cache lookups", () => {
  const cache = new TimelineCache();
  const cached = cache.get(slice, dv, 0, 300);
  const load = spyOn(cache, "get")
    .mockReturnValueOnce({ ...cached, chunk: { ...cached.chunk, dv: dv - 1 } })
    .mockReturnValueOnce({ ...cached, chunk: { ...cached.chunk, seed: 1 } })
    .mockReturnValueOnce(cached)
    .mockImplementationOnce(() => {
      throw new Error("cache failure");
    });
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const source = new DirectorEventSource(scene, 0, cache);
    const chunks: TimelineChunk[] = [];
    const sink = { pushTimeline: (chunk: TimelineChunk) => chunks.push(chunk) };
    for (const t of [0, 240, 540, 840]) source.feed(t, t + 0.1, sink);
    expect(chunks).toEqual(
      [0, 300, 600, 900].map((t) => director(slice, t, 300)),
    );
    expect(load).toHaveBeenCalledTimes(4);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});

test("stream events use director version 3", () => {
  expect(DIRECTOR_VERSION).toBe(3);
});
