// End-to-end timing, seeded PCM and render storage for fireplace foley.
import { expect, test } from "bun:test";
import type { FireEngineEvent } from "../../packages/engine/src/fire/events";
import { Engine } from "../../packages/engine/src/index";
import {
  FIRE_PRESETS,
  type FireTimelineChunk,
} from "../../packages/scene/src/index";

const rate = 48000;
const levels = { kettle: 1, clock: 1, night: 1, poker: 1, purr: 1 };

function engineFor(seed: number, startSec: number) {
  const scene = structuredClone(FIRE_PRESETS["fire/wood-hearth"]);
  scene.seed = seed;
  scene.shared.env.reverb = 0;
  scene.shared.env.space = "none";
  scene.shared.wind.speed = scene.shared.wind.gustiness = 0;
  const engine = new Engine({
    seed,
    startSec,
    sampleRate: rate,
    quality: 2,
    warmup: false,
    debugFinite: true,
  });
  engine.setMix(scene, 0);
  engine.setFireParams(
    {
      fire: { intensity: 0 },
      burn: { roar: 0 },
      foley: levels,
    },
    0,
  );
  return engine;
}

function schedule(
  engine: Engine,
  seed: number,
  startSec: number,
  groups: number,
  omit?: FireTimelineChunk["events"][number]["kind"],
) {
  const events: FireTimelineChunk["events"] = [];
  for (let i = 0; i < groups; i++) {
    const t = startSec + i * 0.5;
    events.push(
      { t: t + 127 / rate, kind: "steam" },
      { t: t + 128 / rate, kind: "poker" },
      { t: t + 129 / rate, kind: "kettle", bout: [0.1, 0.14, 0.3, 0.4] },
      { t: t + 149 / rate, kind: "purr", dur: 20 },
    );
  }
  engine.pushFireTimeline({
    v: 1,
    fv: 1,
    seed,
    kind: "fire",
    sliceHash: "foley",
    t0: startSec,
    t1: startSec + groups * 0.5 + 2,
    curves: {},
    events: events.filter((event) => event.kind !== omit),
  });
}

function render(
  block: number,
  startSec: number,
  seed: number,
  omit?: FireTimelineChunk["events"][number]["kind"],
) {
  const engine = engineFor(seed, startSec);
  schedule(engine, seed, startSec, 3, omit);
  const left = new Float32Array(rate * 1.5);
  const right = new Float32Array(left.length);
  for (let frame = 0; frame < left.length; frame += block) {
    const size = Math.min(block, left.length - frame);
    engine.render(
      left.subarray(frame, frame + size),
      right.subarray(frame, frame + size),
      size,
    );
  }
  const events: FireEngineEvent[] = [];
  engine.drainFireEvents(events);
  expect(events.filter((e) => e.kind === "poker").map((e) => e.frame)).toEqual(
    omit === "poker" ? [] : [128, 24128, 48128],
  );
  return new Bun.CryptoHasher("sha256")
    .update(left)
    .update(right)
    .digest("hex");
}

test("foley timeline gives byte-identical stereo across caller sizes and scene-clock offsets", () => {
  const reference = render(128, 0, 7);
  for (const size of [1, 100, 128, 1000, 4096])
    expect(render(size, 3600, 7)).toBe(reference);
  expect(render(128, 3600, 8)).not.toBe(reference);
  for (const kind of ["kettle", "purr", "poker", "steam"] as const)
    expect(render(128, 0, 7, kind)).not.toBe(reference);
  if (process.env.HP_FIRE_MEASURE) console.log({ foleyPcmSha256: reference });
});

test("foley reuses render storage while all six voices run", () => {
  const engine = engineFor(7, 0);
  schedule(engine, 7, 0, 36);
  const left = new Float32Array(128);
  const right = new Float32Array(128);
  for (let i = 0; i < 2048; i++) engine.render(left, right, 128);
  Bun.gc(true);
  const before = process.memoryUsage();
  for (let i = 0; i < 4096; i++) engine.render(left, right, 128);
  const after = process.memoryUsage();
  const heap = after.heapUsed - before.heapUsed;
  const buffers = after.arrayBuffers - before.arrayBuffers;
  if (process.env.HP_FIRE_MEASURE)
    console.log({ foleyHeapBytes: heap, foleyBufferBytes: buffers });
  expect(buffers).toBeLessThan(64 * 1024);
  expect(heap).toBeLessThan(512 * 1024);
  expect(left.some((x) => x !== 0)).toBe(true);
});

test("prior steam leaves the later seeded Foley voices byte-identical", () => {
  function afterSteam(withSteam: boolean) {
    const engine = engineFor(7, 0);
    engine.pushFireTimeline({
      v: 1,
      fv: 1,
      seed: 7,
      kind: "fire",
      sliceHash: "steam-isolation",
      t0: 0,
      t1: 3,
      curves: {},
      events: withSteam ? [{ t: 0.1, kind: "steam" }] : [],
    });
    schedule(engine, 7, 3, 1, "steam");
    const left = new Float32Array(4 * rate);
    const right = new Float32Array(left.length);
    engine.render(left, right, left.length);
    const digest = (start: number, end: number) =>
      new Bun.CryptoHasher("sha256")
        .update(left.subarray(start, end))
        .update(right.subarray(start, end))
        .digest("hex");
    return [digest(0, rate), digest(3 * rate, 4 * rate)];
  }
  const quiet = afterSteam(false);
  const sauna = afterSteam(true);
  expect(sauna[0]).not.toBe(quiet[0]);
  expect(sauna[1]).toBe(quiet[1]);
});
