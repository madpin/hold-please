// Processor tests: rain-only fixture identity, click-free layer changes, fire restore and 30 Hz fire events.
/// <reference types="bun" />
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { endianness } from "node:os";
import { join } from "node:path";
import type { FireEngineEvent } from "@hold-please/engine";
import {
  type AnyScene,
  director,
  directorSlice,
  FIRE_PRESETS,
  type FireTimelineChunk,
  fireDirector,
  fireSlice,
  type LayerMeta,
  liftV1,
  MIX_PRESETS,
  type Mix,
  PRESETS,
  type Scene,
} from "@hold-please/scene";
import { FirePlayback } from "./fireTimeline";
import { engineLayers, fireParamsOf } from "./mixLayers";
import {
  Processor,
  type ProcessorMessage,
  type ProcessorOptions,
  type ProcessorPost,
} from "./processor";

const RATE = 48000;
const BLOCK = 128;

function harness(options: ProcessorOptions, rate = RATE) {
  const posted: { frame: number; message: ProcessorPost }[] = [];
  let frame = 0;
  const processor = new Processor(rate, structuredClone(options), (message) =>
    posted.push({ frame, message }),
  );
  return {
    processor,
    posted,
    send(message: ProcessorMessage) {
      processor.handle(structuredClone(message));
    },
    render(frames: number) {
      const left = new Float32Array(frames);
      const right = new Float32Array(frames);
      for (let at = 0; at < frames; at += BLOCK) {
        processor.process(
          left.subarray(at, at + BLOCK),
          right.subarray(at, at + BLOCK),
          frame,
          frame / rate,
        );
        frame += BLOCK;
      }
      return [left, right] as const;
    },
  };
}

function fireOptions(mix: AnyScene, tier: 0 | 1 | 2 = 2): ProcessorOptions {
  const params = fireParamsOf(mix);
  if (!params) throw new Error("Expected a fire layer");
  return {
    scene: mix,
    tier,
    fireChunk: fireDirector(fireSlice(mix.seed, params), 0, 300),
  };
}

const fixturesDir = join(import.meta.dir, "../../../../tests/fixtures");
const hashes = JSON.parse(
  readFileSync(join(fixturesDir, "audio-hashes.json"), "utf8"),
) as Record<string, Record<string, string>>;
function pcmHash(left: Float32Array, right: Float32Array) {
  const bytes = (channel: Float32Array) => {
    const view = Buffer.from(
      channel.buffer,
      channel.byteOffset,
      channel.length * 4,
    );
    return endianness() === "LE" ? view : Buffer.from(view).swap32();
  };
  return new Bun.CryptoHasher("sha256")
    .update(bytes(left))
    .update(bytes(right))
    .digest("hex");
}

for (const [id, preset] of Object.entries(PRESETS) as [string, Scene][]) {
  const expected = hashes[`${id}.json`]?.["2s"];
  test(`rain-only ${id} matches the v1 fixture through the old and new processor paths`, () => {
    expect(expected).toBeString();
    const v1 = harness({ scene: preset, tier: 2 });
    expect(pcmHash(...v1.render(2 * RATE))).toBe(expected as string);
    const lifted = harness({ scene: liftV1(preset), tier: 2 });
    expect(pcmHash(...lifted.render(2 * RATE))).toBe(expected as string);
    const layered = harness({ scene: preset, tier: 2 });
    layered.send({
      type: "layer",
      scene: preset,
      layers: engineLayers(preset),
    });
    expect(pcmHash(...layered.render(2 * RATE))).toBe(expected as string);
  });
}

test("a rain-only processor with a timeline posts no fire events", () => {
  const scene = PRESETS["window-storm"];
  const run = harness({
    scene,
    tier: 0,
    chunk: director(directorSlice(scene), 0, 300),
  });
  run.render(RATE);
  expect(run.posted.some((p) => p.message.type === "fireEvents")).toBe(false);
});

// Largest |a − b| in the first `window` samples after the change, relative to the peak of a there.
function jump(a: Float32Array, b: Float32Array, window = 64) {
  let diff = 0;
  let peak = 0;
  for (let i = 0; i < window; i++) {
    diff = Math.max(diff, Math.abs(a[i] - b[i]));
    peak = Math.max(peak, Math.abs(a[i]));
  }
  return diff / peak;
}

const CLICK_BOUND = 0.03; // −30 dB of the local peak

const hearthRain: Mix = MIX_PRESETS["mix/hearth-rain"];
function edit(type: "rain" | "fire", meta: Partial<LayerMeta>): Mix {
  return {
    ...hearthRain,
    layers: hearthRain.layers.map((layer) =>
      layer.type === type ? { ...layer, ...meta } : layer,
    ),
  };
}

// The instant control applies the same change without the ramp; it must break the bound.
for (const [label, next, control] of [
  ["rain −24 dB", edit("rain", { gain: -24 }), true],
  ["rain mute", edit("rain", { mute: true }), true],
  ["fire solo", edit("fire", { solo: true }), true],
  ["fire mute", edit("fire", { mute: true }), false],
] as const) {
  test(`a layer change is click-free: ${label}`, () => {
    const options = fireOptions(hearthRain, 0);
    const steady = harness(options);
    const ramped = harness(options);
    const instant = harness(options);
    const warm = RATE;
    const [a0] = steady.render(warm);
    expect(ramped.render(warm)[0]).toEqual(a0);
    instant.render(warm);
    const layers = engineLayers(next);
    ramped.send({ type: "layer", scene: next, layers });
    for (const layer of layers)
      instant.processor.engine.setLayer(layer.type, layer.gain, layer.mute, 0);
    const [a] = steady.render(BLOCK * 4);
    const [b] = ramped.render(BLOCK * 4);
    const [c] = instant.render(BLOCK * 4);
    const smooth = jump(a, b);
    const abrupt = jump(a, c);
    if (process.env.HP_FIRE_MEASURE) console.log({ label, smooth, abrupt });
    expect(smooth).toBeLessThan(CLICK_BOUND);
    if (control) expect(abrupt).toBeGreaterThan(CLICK_BOUND);
  });
}

test("a quality change restores the fire chunks the processor holds", () => {
  const mix = FIRE_PRESETS["fire/wood-hearth"];
  const options = fireOptions(mix);
  const changed = harness(options);
  changed.render(RATE);
  changed.send({ type: "quality", tier: 1 });
  const restarted = harness(options);
  restarted.send({
    type: "restart",
    scene: mix,
    position: 1,
    tier: 1,
    fireChunk: options.fireChunk,
  });
  expect(changed.render(RATE / 2)).toEqual(restarted.render(RATE / 2));
});

type FirePost = {
  frame: number;
  message: { type: "fireEvents"; events: FireEngineEvent[] };
};

test("fire events are posted at most 30 times a second, in frame order, before the render frame", () => {
  const mix = MIX_PRESETS["mix/hearth-rain"];
  const run = harness(fireOptions(mix, 0));
  const seconds = 10;
  run.render(seconds * RATE);
  const posts = run.posted.filter(
    (p): p is FirePost => p.message.type === "fireEvents",
  );
  expect(posts.length).toBeGreaterThan(0);
  let last = -Infinity;
  let previousPost = -Infinity;
  for (const { frame, message } of posts) {
    expect(frame - previousPost).toBeGreaterThanOrEqual(RATE / 30);
    previousPost = frame;
    for (const e of message.events) {
      expect(e.frame).toBeGreaterThanOrEqual(last);
      expect(e.frame).toBeLessThan(frame + BLOCK);
      last = e.frame;
    }
  }
  for (let s = 0; s < seconds; s++) {
    const inSecond = posts.filter(
      (p) => p.frame >= s * RATE && p.frame < (s + 1) * RATE,
    ).length;
    expect(inSecond).toBeLessThanOrEqual(30);
  }
});

test("a restart at 3600 s reports scene time from there and renders deterministically", () => {
  const mix = FIRE_PRESETS["fire/wood-hearth"];
  const params = fireParamsOf(mix);
  if (!params) throw new Error("Expected a fire layer");
  const slice = fireSlice(mix.seed, params);
  const run = harness({ scene: mix, tier: 0 });
  run.send({
    type: "restart",
    scene: mix,
    position: 3600,
    fireChunk: fireDirector(slice, 3600, 300),
  });
  run.render(RATE);
  expect(run.processor.time).toBeCloseTo(3601, 2);
  const ready = run.posted.find((p) => p.message.type === "ready");
  expect(ready?.message).toMatchObject({ type: "ready", sceneOffset: 3600 });
  const [left, right] = run.render(RATE);
  const again = harness({ scene: mix, tier: 0 });
  again.send({
    type: "restart",
    scene: mix,
    position: 3600,
    fireChunk: fireDirector(slice, 3600, 300),
  });
  again.render(RATE);
  expect(again.render(RATE)).toEqual([left, right]);
});

test("a seek to 3600 s drives the processor with the chunks a continuous player has there", () => {
  const mix = FIRE_PRESETS["fire/wood-hearth"];
  const params = fireParamsOf(mix);
  if (!params) throw new Error("Expected a fire layer");
  const continuous: number[] = [];
  const player = new FirePlayback(mix.seed, params, (c) =>
    continuous.push(c.t0),
  );
  player.initialChunk();
  for (let t = 0; t <= 3900; t++) player.advance(t);

  const seekSent: FireTimelineChunk[] = [];
  const seek = new FirePlayback(
    mix.seed,
    params,
    (c) => seekSent.push(c),
    3600,
  );
  const run = harness({ scene: mix, tier: 0 });
  run.send({
    type: "restart",
    scene: mix,
    position: 3600,
    fireChunk: seek.initialChunk(),
  });
  let metered = 0;
  for (let s = 0; s < 250; s++) {
    run.render(RATE);
    for (const { message } of run.posted.slice(metered))
      if (message.type === "meters") seek.advance(message.time);
    metered = run.posted.length;
    for (const chunk of seekSent.splice(0))
      run.send({ type: "fireTimeline", chunk });
  }
  expect(run.processor.time).toBeCloseTo(3850, 1);
  expect(continuous.filter((t0) => t0 >= 3600)).toEqual([3600, 3900]);
  // The prefetched chunk is the one the continuous player would have sent: it is now held for replay.
  const held = (run.processor as unknown as { fireOps: FireTimelineChunk[] })
    .fireOps;
  expect(held.map((op) => op.t0)).toEqual([3600, 3900]);
  expect(held[1]).toEqual(fireDirector(fireSlice(mix.seed, params), 3900, 300));
  // Sample-level equality with a run advanced from 0 is not asserted: the voices carry noise state
  // from the first second on, so only the director input (chunks, scene time) is comparable.
  expect(run.posted.some((p) => p.message.type === "fireEvents")).toBe(true);
});
