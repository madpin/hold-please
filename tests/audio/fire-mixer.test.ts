// Stereo mixer timing, deterministic control changes, and steady-state memory.
import { expect, spyOn, test } from "bun:test";
import { FireVoice } from "../../packages/engine/src/fire/voice";
import { Engine, type EngineEvent } from "../../packages/engine/src/index";
import {
  createDefaultScene,
  FIRE_PRESETS,
  type FireTimelineChunk,
  liftV1,
  type Mix,
} from "../../packages/scene/src/index";

const rate = 48000;
const fire = FIRE_PRESETS["fire/wood-hearth"].layers[0];
function mix(rain: boolean): Mix {
  const result = liftV1(createDefaultScene(101));
  result.shared.wind = { ...result.shared.wind, speed: 0, gustiness: 0 };
  result.shared.env = { ...result.shared.env, reverb: 0, space: "none" };
  result.layers = rain ? [...result.layers, { ...fire }] : [{ ...fire }];
  return result;
}

const timeline: FireTimelineChunk = {
  v: 1,
  fv: 1,
  kind: "fire",
  seed: 101,
  sliceHash: "fixture",
  t0: 0,
  t1: 1,
  curves: {
    burn: [
      [0, 0.3],
      [0.1, 0.9],
      [1, 0.7],
    ],
  },
  events: [{ kind: "collapse", t: 0.031, strength: 0.7 }],
};

function engineFor(scene: Mix, startSec = 0, seed = scene.seed) {
  const engine = new Engine({
    sampleRate: rate,
    seed,
    startSec,
    debugFinite: true,
  });
  engine.setMix(scene, 0);
  return engine;
}

function render(engine: Engine, frames: number) {
  const l = new Float32Array(frames),
    r = new Float32Array(frames);
  engine.render(l, r, frames);
  return l;
}

function hash(samples: Float32Array) {
  return new Bun.CryptoHasher("sha256").update(samples).digest("hex");
}

for (const rain of [false, true]) {
  const label = rain ? "rain and fire" : "fire only";
  test(
    label +
      " is invariant to render size across a timeline and a parameter edit",
    () => {
      function run(block: number) {
        const engine = engineFor(mix(rain));
        engine.pushFireTimeline(timeline);
        const left = new Float32Array(15037),
          right = left.slice();
        for (const [start, end] of [
          [0, 2048],
          [2048, left.length],
        ]) {
          if (start)
            engine.setFireParams(
              { fire: { intensity: 0.82, distance: 6 } },
              0.1,
            );
          for (let at = start; at < end; at += block) {
            const until = Math.min(end, at + block);
            engine.render(
              left.subarray(at, until),
              right.subarray(at, until),
              until - at,
            );
          }
        }
        return [hash(left), hash(right)];
      }
      const reference = run(15037);
      for (const block of [1, 100, 128, 1000, 4096])
        expect(run(block)).toEqual(reference);
    },
  );

  test(`${label} reuses render storage during timeline and parameter edits`, () => {
    const engine = engineFor(mix(rain));
    const l = new Float32Array(128),
      r = new Float32Array(128);
    const patches = [{ fire: { distance: 2 } }, { fire: { distance: 5 } }];
    function exercise(blocks: number) {
      for (let i = 0; i < blocks; i++) {
        if (i % 1024 === 0) {
          engine.setFireParams(patches[(i / 1024) % 2]);
          const t0 = engine.timeSec;
          engine.pushFireTimeline({
            ...timeline,
            t0,
            t1: t0 + 1,
            curves: {
              burn: [
                [t0, 0.5],
                [t0 + 1, 0.8],
              ],
            },
            events: [],
          });
        }
        engine.render(l, r, 128);
      }
    }
    exercise(2048);
    Bun.gc(true);
    const before = process.memoryUsage();
    exercise(4096);
    const after = process.memoryUsage();
    const heap = after.heapUsed - before.heapUsed,
      buffers = after.arrayBuffers - before.arrayBuffers;
    if (process.env.HP_FIRE_MEASURE) console.log({ label, heap, buffers });
    expect(buffers).toBeLessThan(64 * 1024);
    expect(heap).toBeLessThan(512 * 1024);
    expect(l.some((x) => x !== 0)).toBe(true);
  });
}

test("fire uses the engine seed, independently of its scene-clock offset", () => {
  const sample = (startSec: number, seed: number) =>
    hash(render(engineFor(mix(false), startSec, seed), rate));
  expect(sample(0, 9)).toBe(sample(3600, 9));
  expect(sample(0, 9)).not.toBe(sample(0, 10));
});

function rmsRatioDb(a: Float32Array, b: Float32Array) {
  let ea = 0,
    eb = 0;
  for (let i = 0; i < a.length; i++) {
    ea += a[i] ** 2;
    eb += b[i] ** 2;
  }
  return 10 * Math.log10(ea / eb);
}

for (const measured of ["fire", "rain"] as const) {
  test(`pair trim follows layer presence on ${measured}`, () => {
    const scene = mix(true);
    const other = measured === "rain" ? "fire" : "rain";
    const solo = structuredClone(scene);
    solo.layers = solo.layers.filter((l) => l.type === measured);
    const layer = scene.layers.find((l) => l.type === other);
    if (!layer) throw new Error("Missing test layer");
    layer.mute = true;
    const ref = engineFor(solo),
      pair = engineFor(scene);
    render(ref, rate);
    render(pair, rate);
    function ratio() {
      return rmsRatioDb(render(pair, 4800), render(ref, 4800));
    }
    let previous = ratio();
    expect(previous).toBeWithin(-3.3, -2.7);
    pair.removeLayer(other);
    for (let i = 0; i < 12; i++) {
      const now = ratio();
      expect(Math.abs(now - previous)).toBeLessThan(0.5);
      previous = now;
    }
    expect(Math.abs(previous)).toBeLessThan(0.3);
  });
}

test("layer solo behaves like effective mute", () => {
  for (const solo of ["rain", "fire"]) {
    const a = mix(true),
      b = mix(true);
    for (const layer of a.layers) layer.solo = layer.type === solo;
    for (const layer of b.layers) layer.mute = layer.type !== solo;
    expect(hash(render(engineFor(a), rate))).toBe(
      hash(render(engineFor(b), rate)),
    );
  }
});

test("fire creation aligns to an absolute block, mute and unmute ramp without clicks", () => {
  const empty = mix(false);
  empty.layers = [];
  const engine = engineFor(empty);
  render(engine, 37);
  engine.setLayer("fire", 0, false);
  expect(render(engine, 91).every((x) => x === 0)).toBe(true);
  const settled = render(engine, rate);
  expect(settled.some((x) => x !== 0)).toBe(true);
  engine.setLayer("fire", 0, true);
  const muted = render(engine, Math.round(0.25 * rate));
  expect(muted.subarray(0, 128).some((x) => x !== 0)).toBe(true);
  expect(muted.slice(-128).every((x) => Math.abs(x) < 1e-12)).toBe(true);
  engine.setLayer("fire", 0, false);
  const resumed = render(engine, Math.round(0.25 * rate));
  expect(resumed.slice(-128).some((x) => x !== 0)).toBe(true);
  let prev = settled[settled.length - 1],
    jump = 0;
  for (const buffer of [muted, resumed])
    for (const x of buffer) {
      jump = Math.max(jump, Math.abs(x - prev));
      prev = x;
    }
  expect(jump).toBeLessThan(0.2);
});

test("draining the fire ring preserves pending rain events", () => {
  const engine = new Engine({ sampleRate: rate, seed: 1, solo: "window" });
  engine.setMix(mix(true), 0);
  engine.setParams(
    {
      surfaces: { window: 1 },
      rain: { intensity: 1, closeness: 1, distance: 0 },
    },
    0,
  );
  render(engine, rate);
  engine.drainFireEvents([]);
  const events: EngineEvent[] = [];
  expect(engine.drainEvents(events)).toBeGreaterThan(0);
  expect(events.some((e) => e.type === "glassHit")).toBe(true);
});

test("muted fire stops rendering after the layer ramp", () => {
  const engine = engineFor(mix(false));
  const spy = spyOn(FireVoice.prototype, "block");
  try {
    render(engine, 128);
    expect(spy).toHaveBeenCalledTimes(1);
    engine.setLayer("fire", 0, true);
    render(engine, Math.round(0.25 * rate));
    const calls = spy.mock.calls.length;
    expect(calls).toBeGreaterThan(1);
    render(engine, rate);
    expect(spy).toHaveBeenCalledTimes(calls);
    engine.setLayer("fire", 0, false);
    render(engine, 1024);
    expect(spy.mock.calls.length).toBeGreaterThan(calls);
  } finally {
    spy.mockRestore();
  }
});

test("unmuting a silent fire keeps the rain gain steady", () => {
  const scene = mix(true);
  const fireLayer = scene.layers.find((l) => l.type === "fire");
  if (!fireLayer) throw new Error("Missing fire layer");
  fireLayer.mute = true;
  fireLayer.params = {
    ...fireLayer.params,
    fire: { ...fireLayer.params.fire, intensity: 0 },
    burn: { ...fireLayer.params.burn, roar: 0, crackle: 0, hiss: 0 },
  };
  const changed = engineFor(scene),
    reference = engineFor(scene);
  render(changed, rate);
  render(reference, rate);
  changed.setLayer("fire", 0, false);
  for (let i = 0; i < 10; i++) {
    expect(
      Math.abs(rmsRatioDb(render(changed, 4800), render(reference, 4800))),
    ).toBeLessThan(0.3);
  }
});
