// Sample-clock integration and active thunder render invariants.
import { expect, test } from "bun:test";
import {
  Engine,
  type EngineEvent,
  Rng,
  resolveStrike,
} from "../../packages/engine/src/index";
import { createDefaultScene } from "../../packages/scene/src/index";

const candidate = { u: 0, z: 0, beta: 1, bearing: 0.6, strokes: 3, seed: 2 };
const rate = 48000;
for (const mode of ["realistic", "compressed"] as const)
  test(`${mode} flash timestamp and measured onset at r_min = 3430 m`, () => {
    const scene = createDefaultScene(1);
    scene.env.temperature = 20;
    scene.thunder.power = 1;
    scene.thunder.delayMode = mode;
    let strike = resolveStrike(candidate, scene);
    for (let i = 0; i < 6; i++) {
      scene.thunder.distance += (3430 - strike.plan.min) / 1000;
      strike = resolveStrike(candidate, scene);
    }
    expect(strike.plan.min).toBeCloseTo(3430, 6);
    const engine = new Engine({ sampleRate: rate, seed: 1 }),
      control = new Engine({ sampleRate: rate, seed: 1 });
    engine.setScene(scene);
    control.setScene(scene);
    const flash = 137;
    engine.triggerStrike(candidate, flash / rate);
    const l = new Float32Array(128),
      r = new Float32Array(128),
      cl = new Float32Array(128),
      cr = new Float32Array(128);
    const events: EngineEvent[] = [];
    engine.render(l, r, 128);
    control.render(cl, cr, 128);
    expect(engine.drainEvents(events)).toBe(0);
    const delay = 3430 / (331.3 + 0.606 * 20) / (mode === "compressed" ? 4 : 1);
    const expected = flash + Math.round(delay * rate);
    let onset = Infinity;
    for (let frame = 128; frame < expected + 128; frame += 128) {
      engine.render(l, r, 128);
      control.render(cl, cr, 128);
      if (frame === 128) {
        expect(engine.drainEvents(events)).toBe(1);
        expect(events[0]).toEqual({
          type: "lightning",
          frame: flash,
          distM: strike.distM,
          energy: 1,
          bearing: 0.6,
          strokes: 3,
          flashSeed: 2,
          delaySec: strike.delaySec,
        });
        expect(strike.delaySec).toBeCloseTo(delay, 9);
      }
      for (let j = 0; j < 128; j++) {
        const delta = Math.max(Math.abs(l[j] - cl[j]), Math.abs(r[j] - cr[j]));
        if (frame + j < expected && delta !== 0) throw Error("early arrival");
        if (delta > 0.01) onset = Math.min(onset, frame + j);
      }
    }
    expect(onset - expected).toBeLessThanOrEqual(128);
  });
test("overlapping strike sweeps remain bounded and chunk-invariant", () => {
  const rng = new Rng(3),
    scene = createDefaultScene(1);
  const a = new Engine({ sampleRate: rate, seed: 1 }),
    b = new Engine({ sampleRate: rate, seed: 1 });
  for (const e of [a, b]) e.setScene(scene);
  const frames = rate * 3,
    l = new Float32Array(frames),
    r = new Float32Array(frames);
  const cl = new Float32Array(frames),
    cr = new Float32Array(frames);
  for (let i = 0; i < 16; i++) {
    const thunder = {
      distance: i === 0 ? 0.1 : 0.1 + rng.uniform(),
      power: i === 0 ? 1 : rng.uniform(),
      roll: rng.uniform(),
      spread: rng.uniform(),
      delayMode: "compressed" as const,
    };
    const c = {
      ...candidate,
      bearing: 2 * rng.uniform() - 1,
      seed: rng.uint32(),
      t: i * 0.11,
    };
    for (const e of [a, b]) {
      e.setParams({ thunder });
      expect(e.offerStrike(c)).toBe(true);
    }
  }
  a.render(l, r, frames);
  for (let j = 0; j < frames; j += 317) {
    const n = Math.min(317, frames - j);
    b.render(cl.subarray(j, j + n), cr.subarray(j, j + n), n);
  }
  for (const [x, y] of [
    [l, cl],
    [r, cr],
  ]) {
    expect(Buffer.from(x.buffer).equals(Buffer.from(y.buffer))).toBe(true);
    let peak = 0,
      jump = 0;
    for (let i = 1; i < frames; i++) {
      const m = Math.abs(x[i]);
      if (m > 0 && m < 1.17549435e-38) throw Error("denormal");
      peak = Math.max(peak, m);
      jump = Math.max(jump, Math.abs(x[i] - x[i - 1]));
    }
    expect(peak).toBeLessThanOrEqual(10 ** (-0.5 / 20));
    expect(jump).toBeLessThan(0.65);
  }
});
test("strike admission follows the rain target before the first render", () => {
  const engine = new Engine({ sampleRate: rate, seed: 1 });
  engine.setLayer("rain", 0, true, 0);
  expect(engine.triggerStrike(candidate)).toBe(false);
  engine.setLayer("rain", 0, false, 0);
  expect(engine.triggerStrike(candidate)).toBe(true);
});

test("pending flashes are bounded at 64 and a full pool rejects the next strike", () => {
  const e = new Engine({ sampleRate: rate, seed: 1 });
  e.setScene(createDefaultScene(1));
  for (let i = 0; i < 64; i++)
    expect(e.triggerStrike({ ...candidate, seed: i }, 10 + i)).toBe(true);
  expect(e.triggerStrike(candidate, 80)).toBe(false);
});
test("active rendering reuses channel buffers and bounded heap", () => {
  const e = new Engine({ sampleRate: rate, seed: 1 }),
    scene = createDefaultScene(1);
  scene.thunder.distance = 0.5;
  scene.thunder.roll = 1;
  scene.thunder.delayMode = "compressed";
  e.setScene(scene);
  e.triggerStrike(candidate);
  const l = new Float32Array(128),
    r = new Float32Array(128);
  for (let i = 0; i < 210; i++) e.render(l, r, 128);
  const { thunder: bus } = e as unknown as {
    thunder: { active: ({ plan: { arrival: Float64Array } } | null)[] };
  };
  const active = bus.active,
    v = active.find(Boolean);
  expect(v).toBeTruthy();
  const arrays = v?.plan.arrival;
  Bun.gc(true);
  const before = process.memoryUsage();
  for (let i = 0; i < 750; i++) e.render(l, r, 128);
  Bun.gc(true);
  const after = process.memoryUsage();
  expect(after.heapUsed - before.heapUsed).toBeLessThan(512 * 1024);
  expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(4096);
  expect(bus.active).toBe(active);
  expect(active.find(Boolean)?.plan.arrival).toBe(arrays);
});
