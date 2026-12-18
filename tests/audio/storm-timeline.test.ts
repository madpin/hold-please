// Timeline playback, live thinning and compatibility with undirected audio.
import { expect, test } from "bun:test";
import { Engine, type EngineEvent } from "../../packages/engine/src";
import { resolveStrike } from "../../packages/engine/src/thunder/strike";
import { Timeline } from "../../packages/engine/src/timeline";
import {
  createDefaultScene,
  DIRECTOR_VERSION,
  type TimelineChunk,
} from "../../packages/scene/src";

const rate = 24000;
const seed = 818;
const flash = {
  type: "lightning",
  t: 0.1,
  seed: 3,
  z: 0,
  // Accepted below strikes/min / 60: the former 0.15 under the 30/min density.
  u: 0.075,
  beta: 0.5,
  bearing: 0,
  strokes: 1,
} as const;
function chunk(
  t0: number,
  t1: number,
  m: number,
  hash = String(m),
): TimelineChunk {
  return {
    v: 1,
    dv: DIRECTOR_VERSION,
    sliceHash: hash,
    seed,
    t0,
    t1,
    curves: {
      intensity: [
        [t0, m],
        [t1, m],
      ],
    },
    events: [],
  };
}

test("overlapping edits fade from the outgoing curve for two seconds in both directions", () => {
  const timeline = new Timeline(seed);
  const old = chunk(0, 20, 1);
  old.curves.intensity = [
    [0, 0.5],
    [20, 1.5],
  ];
  timeline.push(old, 0);
  timeline.push(chunk(4, 10, 1.5), 1);
  expect(timeline.curve("intensity", 4)).toBeCloseTo(0.7);
  expect(timeline.curve("intensity", 5)).toBeCloseTo((0.75 + 1.5) / 2);
  expect(timeline.curve("intensity", 6)).toBe(1.5);
  expect(timeline.curve("intensity", 10)).toBe(1.5);
  expect(timeline.curve("intensity", 11)).toBeCloseTo((1.05 + 1.5) / 2);
  expect(timeline.curve("intensity", 12)).toBeCloseTo(1.1);

  const adjacent = new Timeline(seed);
  adjacent.push(chunk(5, 15, 1.4), 0);
  adjacent.push(chunk(0, 5, 0.4), 0);
  expect(adjacent.curve("intensity", 5)).toBeCloseTo(0.4);
  expect(adjacent.curve("intensity", 6)).toBeCloseTo(0.9);
  expect(adjacent.curve("intensity", 7)).toBeCloseTo(1.4);
  adjacent.dropAfter(2);
  expect(adjacent.curve("intensity", 7)).toBe(1);
});

function render(engine: Engine, frames: number) {
  const left = new Float32Array(frames),
    right = new Float32Array(frames);
  engine.render(left, right, frames);
  return new Bun.CryptoHasher("sha256")
    .update(left)
    .update(right)
    .digest("hex");
}

test("rapid replacements release fade ancestors whose two seconds have ended", () => {
  const timeline = new Timeline(seed);
  timeline.push(chunk(0, 600, 1), 0);
  let last = 1;
  for (let i = 1; i <= 60; i++) {
    last = 1 + (i % 2) * 0.5;
    timeline.push(chunk(0, 600, last, `r${i}`), i * 0.5);
  }
  let depth = 0;
  const segments = (
    timeline as unknown as { segments: { previous?: object }[] }
  ).segments;
  for (let s = segments.at(-1); s; s = s.previous as typeof s) depth++;
  expect(depth).toBeLessThanOrEqual(6);
  expect(timeline.curve("intensity", 30.5 + 2)).toBeCloseTo(last);
});

test("undirected audio retains its pre-profile PCM hash", () => {
  const engine = new Engine({ seed, sampleRate: rate });
  engine.pushTimeline({ ...chunk(0, 2, 1.6), dv: DIRECTOR_VERSION - 1 });
  engine.pushTimeline({ ...chunk(0, 2, 1.6), seed: seed + 1 });
  expect(render(engine, 2 * rate)).toBe(
    "639ef64b2649a2fa9ea2d0fbf9cd796add1d7f6aada5cb0f25e01c58b0ddc098",
  );
});

test("a unit wobble changes rain audio only at live variability depth", () => {
  const settings = { seed, sampleRate: rate };
  function sound(wobble: number, variability: number) {
    const engine = new Engine(settings);
    const c = chunk(0, 2, 0.8);
    c.curves.wobble = [[0, wobble]];
    engine.pushTimeline(c);
    engine.setParams({ rain: { variability } }, 0);
    return render(engine, rate);
  }
  expect(sound(1, 0)).toBe(sound(0, 1));
  expect(sound(1, 1)).not.toBe(sound(1, 0));
  expect(sound(1, 1)).toBe(sound(1, 1));
});

test("candidate thinning uses scene-time curves and sliders at the flash frame", () => {
  const engine = new Engine({ seed, sampleRate: rate, startSec: 60 });
  engine.setParams(
    {
      thunder: { rate: 12 },
      wind: { gustiness: 1 },
      rain: { variability: 0, intensity: 0.6 },
    },
    0,
  );
  const c = chunk(60, 62, 0.5);
  c.curves.wobble = [[60, 1]];
  c.curves.tdist = [[60, 0.5]];
  c.events = [0.1, 0.2, 0.3].map((t) => ({ ...flash, t: 60 + t }));
  c.events.push(
    { type: "gust", t: 60.4, u: 0.2999, amp: 1, rise: 1, fall: 2 },
    { type: "gust", t: 60.45, u: 0.3, amp: 1, rise: 1, fall: 2 },
  );
  engine.pushTimeline(c);
  engine.pushTimeline(c);
  render(engine, 0.15 * rate);
  engine.setParams({ rain: { variability: 1 } }, 0);
  render(engine, 0.1 * rate);
  engine.setParams({ thunder: { rate: 0 } }, 0);
  render(engine, rate);
  const events: EngineEvent[] = [];
  engine.drainEvents(events);
  expect(events.filter((e) => e.type === "lightning")).toMatchObject([
    { frame: 4800, distM: 1500 },
  ]);
  expect(events.filter((e) => e.type === "gust")).toMatchObject([
    { frame: 9600 },
  ]);
});

test("quiet windows cover the audible voice including its tail and exclude touching boundaries", () => {
  const engine = new Engine({ seed, sampleRate: rate, startSec: 120 });
  const scene = createDefaultScene(seed);
  engine.setScene(scene, 0);
  const strike = resolveStrike(flash, scene);
  const frame = Math.round((1 + strike.delaySec) * rate);
  const start = 120 + frame / rate;
  const end =
    120 + (frame + Math.ceil((strike.plan.duration + 3) * rate)) / rate;
  for (const [a, b, reject] of [
    [start - 1, start, false],
    [end, end + 1, false],
    [end - 0.1, end + 1, true],
    [start - 1, start + 0.1, true],
  ] as const) {
    engine.setQuietWindows([[a, b]]);
    expect(engine.triggerStrike(flash, 1)).toBe(!reject);
  }
});

test("directed wind responds to the gust envelope, curve and storm coupling", () => {
  function wind(m: number, curve: number, amp: number, coupling: number) {
    const engine = new Engine({ seed, sampleRate: rate, solo: "wind" });
    engine.setParams(
      {
        wind: { speed: 0.6, gustiness: 1 },
        director: { windCoupling: coupling },
      },
      0,
    );
    const c = chunk(0, 3, m);
    c.curves.gust = [[0, curve]];
    c.events = [{ type: "gust", t: 0.2, u: 0, amp, rise: 1, fall: 2 }];
    engine.pushTimeline(c);
    const left = new Float32Array(2 * rate),
      right = left.slice();
    engine.render(left, right, left.length);
    let sum = 0,
      peak = 0;
    for (const x of left) {
      sum += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    expect(peak).toBeLessThan(10 ** (-1 / 20));
    return sum;
  }
  const base = wind(1, 0, 0, 0);
  expect(wind(1, 1, 0, 0)).toBeGreaterThan(base);
  expect(wind(1, 0, 1, 0)).toBeGreaterThan(base);
  expect(wind(1.5, 0, 0, 1)).toBeGreaterThan(base);
  expect(wind(1.5, 0, 0, 0)).toBe(base);
});

test("near simultaneous strikes retain a decibel of headroom in a directed mix", () => {
  function peak(directed: boolean) {
    const engine = new Engine({ seed, sampleRate: rate });
    engine.setParams(
      { thunder: { distance: 0.1, power: 1, delayMode: "compressed" } },
      0,
    );
    if (directed) engine.pushTimeline(chunk(0, 6, 1));
    for (let i = 0; i < 3; i++)
      engine.triggerStrike({ ...flash, beta: 1, seed: flash.seed }, 0);
    const left = new Float32Array(2 * rate),
      right = left.slice();
    engine.render(left, right, left.length);
    let greatest = 0;
    for (let i = 0; i < left.length; i++)
      greatest = Math.max(greatest, Math.abs(left[i]), Math.abs(right[i]));
    return greatest;
  }
  expect(peak(false)).toBeGreaterThan(10 ** (-1 / 20));
  expect(peak(true)).toBeLessThan(10 ** (-1 / 20));
});
