// Browser timeline request, fallback and prefetch tests.
/// <reference types="bun" />
import { expect, spyOn, test } from "bun:test";
import { mock } from "node:test";
import {
  createDefaultScene,
  type DirectorSlice,
  directorSlice,
  type TimelineChunk,
} from "@hold-please/scene";
import { RemoteTimeline } from "./RemoteTimeline";
import { LocalTimeline, TimelinePlayback } from "./timeline";

const scene = createDefaultScene(42);
const slice = directorSlice(scene);
const local = new LocalTimeline();
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

function requestChunk(init: RequestInit) {
  const request = JSON.parse(String(init.body)) as {
    slice: DirectorSlice;
    fromSec: number;
  };
  return local.load(request.slice, request.fromSec);
}

test("deduplicates requests, retries with backoff and falls back on 500", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let calls = 0;
    const remote = new RemoteTimeline(async () => {
      calls++;
      return new Response(null, { status: 500 });
    });
    const first = remote.load(slice, 300);
    expect(remote.load(slice, 300)).toBe(first);
    await nextTurn();
    mock.timers.tick(199);
    expect(calls).toBe(1);
    mock.timers.tick(1);
    expect(await first).toEqual(local.load(slice, 300));
    expect(calls).toBe(2);
  } finally {
    mock.timers.reset();
  }
});

test("aborts a stalled request and uses the local director after two seconds", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let signal: AbortSignal | undefined;
    const remote = new RemoteTimeline((_path, init) => {
      signal = init.signal ?? undefined;
      return new Promise(() => {});
    });
    const pending = remote.load(slice, 300);
    mock.timers.tick(1999);
    expect(signal?.aborted).toBe(false);
    mock.timers.tick(1);
    expect(await pending).toEqual(local.load(slice, 300));
    expect(signal?.aborted).toBe(true);
  } finally {
    mock.timers.reset();
  }
});

test("offline falls back without requesting and recovers on the next range", async () => {
  let online = false;
  let calls = 0;
  const remote = new RemoteTimeline(
    async (_path, init) => {
      calls++;
      return Response.json(requestChunk(init));
    },
    () => online,
  );
  expect(await remote.load(slice, 300)).toEqual(local.load(slice, 300));
  expect(calls).toBe(0);
  online = true;
  expect(await remote.load(slice, 600)).toEqual(local.load(slice, 600));
  expect(calls).toBe(1);
});

test("discards incorrect seed and director version and warns once", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const remote = new RemoteTimeline(async (_path, init) => {
      const chunk = requestChunk(init);
      return Response.json(
        chunk.t0 === 0
          ? { ...chunk, seed: chunk.seed + 1 }
          : { ...chunk, dv: chunk.dv + 1 },
      );
    });
    for (const from of [0, 300])
      expect(await remote.load(slice, from)).toEqual(local.load(slice, from));
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});

test("prefetches 60 seconds ahead and ignores stale replies after a director edit", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const requests: { chunk: TimelineChunk; complete: () => void }[] = [];
    const remote = new RemoteTimeline(async (_path, init) => {
      const chunk = requestChunk(init);
      if (!chunk.t0) return Response.json(chunk);
      return new Promise((resolve) => {
        requests.push({ chunk, complete: () => resolve(Response.json(chunk)) });
      });
    });
    const sent: TimelineChunk[] = [];
    const drops: number[] = [];
    const playback = new TimelinePlayback(
      scene,
      remote,
      (chunk) => sent.push(chunk),
      (time) => drops.push(time),
    );
    await playback.initialChunk();
    playback.advance(239, scene.seed);
    expect(requests).toHaveLength(0);
    playback.advance(240, scene.seed);
    playback.advance(241, scene.seed);
    expect(requests).toHaveLength(1);
    playback.update({
      ...scene,
      director: { ...scene.director, windCoupling: 1 },
    });
    mock.timers.tick(500);
    expect(requests).toHaveLength(1);
    expect(drops).toEqual([]);

    const edited = {
      ...scene,
      director: { ...scene.director, evolution: "building" as const },
    };
    playback.update(edited);
    mock.timers.tick(399);
    expect(requests).toHaveLength(1);
    mock.timers.tick(1);
    expect(drops).toEqual([261]);
    expect(requests).toHaveLength(2);
    requests[0].complete();
    requests[1].complete();
    await nextTurn();
    expect(sent).toEqual([local.load(directorSlice(edited), 300)]);
  } finally {
    mock.timers.reset();
  }
});

test("uses a local chunk before the boundary if a late prefetch is still pending", async () => {
  const pending = Promise.withResolvers<TimelineChunk>();
  const sent: TimelineChunk[] = [];
  const playback = new TimelinePlayback(
    scene,
    {
      load: (_slice, from) =>
        from === 0 ? local.load(slice, from) : pending.promise,
    },
    (chunk) => sent.push(chunk),
    () => {},
  );
  playback.initialChunk();
  playback.advance(297, scene.seed);
  expect(sent).toHaveLength(0);
  playback.advance(298, scene.seed);
  pending.resolve(local.load(slice, 300));
  await nextTurn();
  expect(sent).toEqual([local.load(slice, 300)]);
});
