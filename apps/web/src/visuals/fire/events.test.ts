import { expect, test } from "bun:test";
import { connectFireScene, publishFireEvents } from "../../audio/fireEvents";
import { frameTime } from "../../audio/timing";
import {
  createEvents,
  eventResponse,
  FIRE_LIGHT_CAP,
  type FireVisualEvent,
} from "./events";

test("collapse is sampled once per frame throughout its visible lifetime", () => {
  const events = createEvents();
  const collapse = { kind: "collapse", frame: 100, amp: 0.8, x: 0 } as const;
  events.event(collapse, 2);
  events.event(collapse, 2);
  expect(events.sample(1)).toHaveLength(0);
  expect(events.sample(2)).toEqual([{ ...collapse, at: 2 }]);
  expect(events.sample(6)).toHaveLength(0);
});

test("a collapse is sampled again after the clock seeks back", () => {
  const events = createEvents();
  const collapse = { kind: "collapse", frame: 7, amp: 0.8, x: 0 } as const;
  events.event(collapse, 2.8);
  expect(events.sample(7)).toHaveLength(0);
  expect(events.sample(3)).toEqual([{ ...collapse, at: 2.8 }]);
});

const kinds = [
  "tick",
  "pop",
  "sizzle",
  "thump",
  "collapse",
  "flare",
  "gust",
  "log",
  "poker",
  "ignite",
  "relay",
] as const;

test("same frames -> same sparks and light across insertion orders", () => {
  const events = createEvents();
  const reversed = createEvents();
  const input = kinds.map((kind, i) => ({
    kind,
    frame: 48000 + i * 120,
    amp: 0.96,
    x: 0.18,
  }));
  for (const e of input) events.event(e, e.frame / 48000);
  for (const e of input.toReversed()) reversed.event(e, e.frame / 48000);
  const responses = events.sample(1.1).map(eventResponse);
  expect(responses).toHaveLength(kinds.length);
  expect(responses[0].sparks.length).toBeGreaterThanOrEqual(1);
  expect(responses[1].sparks.length).toBeGreaterThanOrEqual(10);
  expect(responses.at(-1)?.sparks).toEqual([]);
  expect(events.sample(1.1).map(eventResponse)).toEqual(responses);
  expect(reversed.sample(1.1).map(eventResponse)).toEqual(responses);
  for (let i = 0; i <= 700; i++) {
    const time = 1 + i / 1000;
    expect(reversed.light(time)).toBe(events.light(time));
  }
});

test("audio bus preserves frameTime with a clamped visual latency offset", () => {
  const origin = 2.37;
  const frame = 15391;
  const rate = 44100;
  for (const [offset, expected] of [
    [undefined, 0],
    [0.07, 0.07],
    [1, 0.15],
    [-1, -0.05],
  ] as const) {
    const events = createEvents(offset);
    const disconnect = connectFireScene(events);
    try {
      publishFireEvents([{ kind: "pop", frame, amp: 1, x: 0 }], origin, rate);
      const at = frameTime(origin, frame, rate) + expected;
      expect(events.sample(at - 0.000001)).toEqual([]);
      expect(events.sample(at)[0].at).toBe(at);
    } finally {
      disconnect();
    }
  }
});

test("dedupe uses kind and frame and keeps exact lifetime boundaries", () => {
  const events = createEvents();
  for (const kind of ["tick", "pop", "collapse"] as const) {
    const e = { kind, frame: 16, amp: 1, x: 0 };
    events.event(e, 2);
    events.event(e, 3);
  }
  expect(events.sample(2).map((event) => event.kind)).toEqual([
    "collapse",
    "pop",
    "tick",
  ]);
  expect(events.sample(2 + 3.3)).toEqual([]);
  expect(events.sample(2.1)).toHaveLength(3);
});

test("bounded history keeps the newest events and the last 16 collapses", () => {
  const events = createEvents();
  for (let i = 4999; i >= 0; i--) {
    events.event({ kind: "tick", frame: i, amp: 1, x: 0 }, i / 10000);
    events.event({ kind: "collapse", frame: i, amp: 1, x: 0 }, i / 10000);
  }
  const retained = events.sample(0.5);
  expect(retained.filter((e) => e.kind === "tick").map((e) => e.frame)).toEqual(
    Array.from({ length: 256 }, (_, i) => 4744 + i),
  );
  expect(
    retained.filter((e) => e.kind === "collapse").map((e) => e.frame),
  ).toEqual(Array.from({ length: 16 }, (_, i) => 4984 + i));
  expect(events.sample(0.4)).toEqual([]);
  const ticks = createEvents();
  for (const event of retained.filter((e) => e.kind === "tick"))
    ticks.event(event, event.at);
  expect(ticks.light(0.55)).toBeLessThan(0.025);
});

function pop(events: ReturnType<typeof createEvents>, at: number) {
  events.event(
    { kind: "pop", frame: Math.round(at * 48000), amp: 1, x: 0 },
    at,
  );
}

test("nearby pops soft-saturate with a bounded 1 ms light change", () => {
  const first = createEvents();
  const second = createEvents();
  const pair = createEvents();
  pop(first, 1);
  pop(second, 1.05);
  pop(pair, 1.05);
  pop(pair, 1);
  let peak = 0;
  let previous = 0;
  let sumPeak = 0;
  for (let i = 0; i <= 800; i++) {
    const time = 1 + i / 1000;
    const value = pair.light(time);
    peak = Math.max(peak, value);
    sumPeak = Math.max(sumPeak, first.light(time) + second.light(time));
    expect(Math.abs(value - previous)).toBeLessThanOrEqual(0.16 / 280 + 1e-12);
    expect(pair.light(time, true)).toBe(0);
    previous = value;
  }
  expect(peak).toBeGreaterThan(0.1);
  expect(peak).toBeLessThanOrEqual(FIRE_LIGHT_CAP);
  expect(peak).toBeLessThan(sumPeak);
});

test("dense 60 s light series stays within three general flashes per rolling second", () => {
  const events = createEvents();
  const stream: { event: FireVisualEvent; at: number }[] = [];
  let seed = 193;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const flashKinds = ["pop", "collapse", "ignite", "flare", "tick"] as const;
  for (let second = 0; second < 60; second++) {
    const cluster = second + 0.14 * random();
    const count = 10 + Math.floor(11 * random());
    for (let i = 0; i < count; i++) {
      const frame = Math.floor(
        (cluster + (second < 30 ? 0 : (i % 3) * 0.28) + random() * 0.09) *
          48000,
      );
      stream.push({
        event: {
          kind: flashKinds[i % flashKinds.length],
          frame,
          amp: 0.55 + 0.45 * random(),
          x: 0,
        },
        at: frameTime(0, frame, 48000),
      });
    }
  }
  stream.sort((a, b) => a.at - b.at);
  let index = 0;
  let valley = 1;
  let peak = 1;
  let rising = false;
  const flashes: number[] = [];
  for (let step = 0; step <= 61 * 200; step++) {
    const time = step / 200;
    while (index < stream.length && stream[index].at <= time) {
      const { event, at } = stream[index++];
      events.event(event, at);
    }
    const boost = events.light(time);
    expect(boost).toBeLessThanOrEqual(FIRE_LIGHT_CAP + 1e-12);
    // The renderer receives only a scalar. Multiplication preserves the red fraction.
    const rgb = [1, 0.45, 0.2].map((channel) => channel * (1 + boost));
    expect(rgb[0] / (rgb[0] + rgb[1] + rgb[2])).toBeLessThan(0.8);
    const luminance = 1 + boost;
    if (rising) {
      peak = Math.max(peak, luminance);
      if (peak - luminance >= 0.1 * luminance) {
        flashes.push(time);
        valley = luminance;
        rising = false;
      }
    } else {
      valley = Math.min(valley, luminance);
      if (luminance - valley >= 0.1 * valley) {
        peak = luminance;
        rising = true;
      }
    }
  }
  expect(flashes.length).toBeGreaterThan(20);
  for (let i = 3; i < flashes.length; i++) {
    expect(flashes[i] - flashes[i - 3]).toBeGreaterThan(1);
  }
});
