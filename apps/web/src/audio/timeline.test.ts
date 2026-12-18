// Timeline loading, lightning scheduling and audio timing tests.
/// <reference types="bun" />
import { expect, spyOn, test } from "bun:test";
import { mock } from "node:test";
import {
  acceptStrike,
  Engine,
  type EngineEvent,
  resolveStrike,
} from "@hold-please/engine";
import {
  createDefaultScene,
  director,
  directorSlice,
  directorSliceHash,
  type TimelineChunk,
} from "@hold-please/scene";
import { previewCandidate, previewDelayText } from "./previewStrike";
import { StrikeScheduler } from "./strikeScheduler";
import { LocalTimeline, TimelinePlayback } from "./timeline";

const flashes = (chunk: TimelineChunk) =>
  chunk.events.filter((event) => event.type === "lightning");

test("quality changes restore compatible chunks in arrival order", () => {
  const slice = directorSlice(createDefaultScene(42));
  const scheduler = new StrikeScheduler(slice.seed);
  const a = director(slice, 0, 300);
  const b = director(slice, 300, 300);
  const received: TimelineChunk[] = [];
  const sink = { pushTimeline: (chunk: TimelineChunk) => received.push(chunk) };
  for (const chunk of [a, b, { ...a, dv: a.dv + 1 }, { ...a, seed: 1 }])
    scheduler.push(chunk, sink, 0);
  expect(received).toEqual([a, b]);
  scheduler.dropAfter(299);
  scheduler.restore(sink);
  expect(received).toEqual([a, b, a]);
});

test("playback replaces incompatible initial and prefetched chunks locally", () => {
  const scene = createDefaultScene(42);
  const chunk = director(directorSlice(scene), 0, 300);
  const sent: TimelineChunk[] = [];
  const playback = new TimelinePlayback(
    scene,
    { load: () => ({ ...chunk, dv: chunk.dv - 1 }) },
    (c) => sent.push(c),
    () => {},
  );
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(playback.initialChunk()).toEqual(chunk);
    playback.advance(250, scene.seed);
    expect(sent).toEqual([director(directorSlice(scene), 300, 300)]);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});

test("only slice edits debounce and replace prefetched chunks beyond the cutoff", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const scene = createDefaultScene(42);
    const source = new LocalTimeline();
    const load = spyOn(source, "load");
    const drops: number[] = [];
    const sent: TimelineChunk[] = [];
    const timeline = new TimelinePlayback(
      scene,
      source,
      (chunk) => sent.push(chunk),
      (time) => drops.push(time),
    );

    timeline.initialChunk();
    timeline.advance(239, scene.seed);
    expect(load).toHaveBeenCalledTimes(1);
    timeline.advance(240, scene.seed);
    expect(load).toHaveBeenCalledTimes(2);
    expect(sent[0].t0).toBe(300);

    timeline.update({
      ...scene,
      thunder: { ...scene.thunder, rate: 0, delayMode: "compressed" },
    });
    timeline.update({
      ...scene,
      rain: { ...scene.rain, intensity: 1, variability: 0.9 },
    });
    mock.timers.tick(1000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(drops).toEqual([]);

    const edited = { ...scene, director: { ...scene.director, arcMin: 12 } };
    timeline.update(edited);
    mock.timers.tick(300);
    edited.director.loop = !edited.director.loop;
    timeline.update(edited);
    timeline.advance(250, scene.seed);
    mock.timers.tick(399);
    expect(load).toHaveBeenCalledTimes(2);
    mock.timers.tick(1);
    expect(drops).toEqual([270]);
    expect(load).toHaveBeenCalledTimes(3);
    expect(sent[1].sliceHash).toBe(directorSliceHash(directorSlice(edited)));

    timeline.advance(290, scene.seed);
    timeline.update(scene);
    mock.timers.tick(400);
    expect(drops).toEqual([270, 310]);
    expect(load).toHaveBeenCalledTimes(3);

    timeline.update({ ...scene, seed: 43 });
    mock.timers.tick(400);
    expect(load).toHaveBeenCalledTimes(4);
    expect(sent[2]).toMatchObject({ t0: 0, seed: 43 });
  } finally {
    mock.timers.reset();
  }
});

test("an hour of director candidates yields rate times intensity gain, and zero yields none", () => {
  const scene = createDefaultScene(42);
  const candidates = flashes(director(directorSlice(scene), 0, 3600));
  for (const intensity of [0.2, 0.6, 1]) {
    scene.thunder.rate = 6;
    scene.rain.intensity = intensity;
    const gain = Math.max(0.05, Math.min(2.5, (intensity / 0.6) ** 2));
    const expected = 60 * scene.thunder.rate * gain;
    const accepted = candidates.filter((c) =>
      acceptStrike(c, scene, intensity),
    );
    expect(Math.abs(accepted.length - expected)).toBeLessThan(
      4 * Math.sqrt(expected),
    );

    scene.thunder.rate = 0;
    expect(candidates.some((c) => acceptStrike(c, scene, intensity))).toBe(
      false,
    );
  }
  expect(acceptStrike(previewCandidate, scene, 1)).toBe(false);
});

test("preview readout follows the resolved channel delay", () => {
  const scene = createDefaultScene(42);
  for (const distance of [0.3, 3, 12]) {
    scene.thunder.distance = distance;
    scene.env.temperature = 26;
    for (const mode of ["realistic", "compressed"] as const) {
      scene.thunder.delayMode = mode;
      expect(previewDelayText(scene)).toBe(
        `sound arrives in ${resolveStrike(previewCandidate, scene).delaySec.toFixed(1)} s`,
      );
    }
  }
});

test("a scheduled lightning event precedes rendered thunder by the resolved delay", () => {
  const scene = createDefaultScene(42);
  scene.rain.intensity = 1;
  scene.thunder.distance = 1;
  scene.thunder.rate = 12;
  const sampleRate = 24000;
  const candidate = { ...previewCandidate, t: 0.213 };
  for (const delayMode of ["realistic", "compressed"] as const) {
    scene.thunder.delayMode = delayMode;
    const engine = new Engine({
      sampleRate,
      seed: scene.seed,
      quality: 0,
      solo: "window",
    });
    scene.surfaces.window = 0;
    engine.setScene(scene, 0);
    engine.pushTimeline({
      ...director(directorSlice(scene), 0, 300),
      curves: {},
      events: [candidate],
    });
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    const events: EngineEvent[] = [];
    let onset = -1;
    const { delaySec } = resolveStrike(candidate, scene);
    while (engine.timeSec < candidate.t + delaySec + 0.05 && onset === -1) {
      const now = engine.timeSec;
      engine.render(left, right, left.length);
      engine.drainEvents(events);
      const i = left.findIndex((x) => Math.abs(x) > 1e-8);
      if (i !== -1) onset = Math.round(now * sampleRate) + i;
    }
    const lightning = events.filter((e) => e.type === "lightning");
    expect(lightning).toHaveLength(1);
    expect(lightning[0].frame).toBe(Math.round(candidate.t * sampleRate));
    expect(
      Math.abs((onset - lightning[0].frame) / sampleRate - delaySec),
    ).toBeLessThan(0.02);
  }
});

test("chunks carry director version 3", () => {
  const chunk = director(directorSlice(createDefaultScene(42)), 0, 300);
  expect(chunk.dv).toBe(3);
});
