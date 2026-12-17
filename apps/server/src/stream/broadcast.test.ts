// Broadcast admission, timing, subscriber backlog, and teardown tests.

import { afterEach, expect, test } from "bun:test";
import { createDefaultScene } from "@hold-please/scene";
import { BroadcastRegistry } from "./broadcast";
import type { createRenderer, StreamRenderer } from "./renderer";

const scene = createDefaultScene(7);
const request = {
  id: "rain",
  scene,
  seed: scene.seed,
  t: 27,
  ip: "client",
  signal: new AbortController().signal,
};
const registries: BroadcastRegistry[] = [];
afterEach(() => {
  for (const registry of registries.splice(0)) registry.stop();
});

function fixture(
  options: {
    maxRenders?: number;
    maxListeners?: number;
    renderer?: typeof createRenderer;
  } = {},
) {
  let ms = 0;
  let frames = 0;
  let closed = 0;
  const starts: [number, number][] = [];
  const timers = new Set<() => void>();
  const registry = new BroadcastRegistry({
    maxRenders: 10,
    maxListeners: 50,
    clock: {
      now: () => ms,
      every(interval, callback) {
        expect(interval).toBe(100);
        timers.add(callback);
        return () => timers.delete(callback);
      },
    },
    renderer: async (_scene, seed, start) => {
      starts.push([seed, start]);
      return {
        render(n) {
          expect(n).toBeLessThanOrEqual(4800);
          const data = new Uint8Array(Math.floor(n / 3)).fill(
            Math.floor(frames / 4800) % 256,
          );
          frames += n;
          return data;
        },
        close() {
          closed++;
          return new Uint8Array();
        },
      };
    },
    ...options,
  });
  registries.push(registry);
  return {
    registry,
    timers,
    starts,
    frames: () => frames,
    closed: () => closed,
    advance(delta: number) {
      ms += delta;
      for (const callback of timers) callback();
    },
  };
}

test("shares the first offset and clock, bursts four seconds then continues live", async () => {
  const f = fixture({ maxRenders: 1 });
  await f.registry.subscribe(request);
  expect(f.frames()).toBe(48_000);
  f.advance(5300);
  expect(f.frames()).toBe(302_400);
  const late = await f.registry.subscribe({ ...request, t: 900 });
  expect(f.starts).toEqual([[7, 27]]);
  expect(f.registry.renders).toBe(1);
  expect(f.registry.listeners).toBe(2);

  const reader = late.getReader();
  for (let i = 23; i < 63; i++) {
    const { value } = await reader.read();
    expect(value?.length).toBe(1600);
    expect(value?.[0]).toBe(i);
  }
  const next = reader.read();
  f.advance(100);
  expect((await next).value?.[0]).toBe(63);
  await reader.cancel();
  expect(f.registry.listeners).toBe(1);
});

test("drops a stalled reader beyond eight seconds and frees an idle render", async () => {
  const f = fixture();
  const stream = await f.registry.subscribe(request);
  f.advance(7000);
  expect(f.registry.listeners).toBe(1);
  f.advance(100);
  expect(f.registry.listeners).toBe(0);
  await expect(stream.getReader().read()).rejects.toThrow("backlog");
  f.advance(29_900);
  expect(f.registry.renders).toBe(1);
  f.advance(100);
  expect(f.registry.renders).toBe(0);
  expect(f.timers.size).toBe(0);
  expect(f.closed()).toBe(1);
  f.registry.stop();
  expect(f.closed()).toBe(1);
});

test("abort, sleep and cancellation affect only their subscriber", async () => {
  const f = fixture({
    renderer: async () => ({
      render: () => new Uint8Array(),
      close: () => new Uint8Array(),
    }),
  });
  const abort = new AbortController();
  const first = await f.registry.subscribe({
    ...request,
    signal: abort.signal,
  });
  const sleep = await f.registry.subscribe({ ...request, sleepMin: 5 });
  const live = await f.registry.subscribe(request);
  abort.abort();
  expect(f.registry.listeners).toBe(2);
  expect((await first.getReader().read()).done).toBe(true);
  f.advance(299_900);
  expect(f.registry.listeners).toBe(2);
  f.advance(100);
  expect((await sleep.getReader().read()).done).toBe(true);
  expect(f.registry.listeners).toBe(1);
  await live.cancel();
  f.advance(30_000);
  expect(f.timers.size).toBe(0);
});

test("enforces caps across overlapping startups and joins at capacity", async () => {
  const f = fixture({ maxListeners: 2, maxRenders: 1 });
  const a = f.registry.subscribe(request);
  const b = f.registry.subscribe(request);
  await expect(f.registry.subscribe(request)).rejects.toMatchObject({
    status: 503,
    code: "at_capacity",
    retryAfter: 30,
  });
  await expect(
    f.registry.subscribe({ ...request, id: "other" }),
  ).rejects.toMatchObject({ status: 503, retryAfter: 30 });
  await Promise.all([a, b]);
  expect(f.starts.length).toBe(1);
  f.registry.stop();
  expect(f.registry.listeners).toBe(0);
  expect(f.timers.size).toBe(0);
});

test("free seeds are charged only on creation and concurrent IP slots span keys", async () => {
  const f = fixture();
  const first = await f.registry.subscribe({ ...request, seed: 11 });
  await f.registry.subscribe({ ...request, seed: 11 });
  await f.registry.subscribe({ ...request, seed: 12 });
  await expect(
    f.registry.subscribe({ ...request, seed: 13 }),
  ).rejects.toMatchObject({ status: 429, retryAfter: 300 });
  await f.registry.subscribe(request);
  await expect(
    f.registry.subscribe({ ...request, id: "other" }),
  ).rejects.toThrow("concurrent listeners");
  await first.cancel();
  await f.registry.subscribe({ ...request, id: "other" });
  expect(f.registry.listeners).toBe(4);
  expect(f.registry.renders).toBe(4);
});

test("failed and interrupted initialization release reservations and resources", async () => {
  let succeed!: (renderer: StreamRenderer) => void;
  let attempts = 0;
  const f = fixture({
    renderer: async () => {
      if (++attempts === 1) throw Error("failed init");
      return await new Promise<StreamRenderer>((resolve) => {
        succeed = resolve;
      });
    },
  });
  await expect(f.registry.subscribe(request)).rejects.toThrow("failed init");
  expect(f.registry.renders).toBe(0);
  expect(f.registry.listeners).toBe(0);
  const initializing = f.registry.subscribe(request);
  f.registry.stop();
  let closed = false;
  succeed({
    render: () => new Uint8Array(),
    close: () => {
      closed = true;
      return new Uint8Array();
    },
  });
  const stream = await initializing;
  expect((await stream.getReader().read()).done).toBe(true);
  expect(closed).toBe(true);
  expect(f.timers.size).toBe(0);
});

test("shutdown delivers the encoder tail before closing connected readers", async () => {
  const f = fixture({
    renderer: async () => ({
      render: () => new Uint8Array(),
      close: () => Uint8Array.of(42),
    }),
  });
  const reader = (await f.registry.subscribe(request)).getReader();
  f.registry.stop();
  expect((await reader.read()).value).toEqual(Uint8Array.of(42));
  expect((await reader.read()).done).toBe(true);
  expect(f.timers.size).toBe(0);
});
