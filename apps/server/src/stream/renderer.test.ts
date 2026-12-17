// Stream timeline, PCM determinism and MP3 decoding checks.
import { expect, test } from "bun:test";
import { Engine } from "@hold-please/engine";
import {
  director,
  directorSlice,
  PRESETS,
  type TimelineChunk,
} from "@hold-please/scene";
import { DirectorEventSource, type EventSource, NoEvents } from "./events";
import { MP3_FRAME_BYTES } from "./mp3";
import {
  createRenderer,
  SAMPLE_RATE,
  SceneRenderer,
  TICK_FRAMES,
} from "./renderer";

const scene = { ...PRESETS["window-storm"], seed: 945 };
const start = 296.125;

test("stream prefetch delivers the same complete chunks as local playback across boundaries", () => {
  const events = new DirectorEventSource(scene, start);
  const chunks: TimelineChunk[] = [];
  for (let tick = 0; tick < 600; tick++) {
    events.feed(start + tick / 10, start + (tick + 1) / 10, {
      pushTimeline: (chunk) => chunks.push(chunk),
      offerStrike: () => {
        throw new Error("Candidates belong to the engine");
      },
    });
  }
  expect(chunks).toEqual(
    [0, 300, 600].map((from) => director(directorSlice(scene), from, 300)),
  );
});

test("stream PCM matches a local engine across a chunk boundary at a nonzero offset", () => {
  const offset = 299.97;
  const engine = new Engine({
    sampleRate: SAMPLE_RATE,
    seed: scene.seed,
    startSec: offset,
  });
  engine.setScene(scene, 0);
  for (const from of [0, 300])
    engine.pushTimeline(director(directorSlice(scene), from, 300));
  const l = new Float32Array(128),
    r = new Float32Array(128);
  const empty = new Uint8Array(0);
  const renderer = new SceneRenderer(scene, offset, {
    encode(left, right) {
      for (let n = 0; n < left.length; n += 128) {
        const count = Math.min(128, left.length - n);
        engine.render(l, r, count);
        expect(left.subarray(n, n + count)).toEqual(l.subarray(0, count));
        expect(right.subarray(n, n + count)).toEqual(r.subarray(0, count));
      }
      return empty;
    },
    flush: () => empty,
  });
  renderer.render(TICK_FRAMES);
  renderer.close();
});

test("repeated scene, seed and start produce byte-identical finite, unclipped PCM at encoder input", () => {
  const storm = {
    ...scene,
    rain: { ...scene.rain, intensity: 1 },
    thunder: {
      ...scene.thunder,
      rate: 12,
      distance: 0.1,
      delayMode: "compressed" as const,
    },
  };
  const flash = director(directorSlice(storm), start, 60).events.find(
    (c) => c.type === "lightning",
  );
  if (!flash) throw new Error("Missing test strike");
  const offset = flash.t - 0.05;
  function capture(events?: EventSource) {
    const hash = new Bun.CryptoHasher("sha256");
    let peak = 0;
    const silent = new Uint8Array(0);
    const renderer = new SceneRenderer(
      storm,
      offset,
      {
        encode(left, right) {
          for (const channel of [left, right]) {
            hash.update(channel);
            for (const sample of channel)
              peak = Math.max(peak, Math.abs(sample));
          }
          return silent;
        },
        flush: () => silent,
      },
      events,
    );
    for (let tick = 0; tick < 30; tick++) renderer.render(TICK_FRAMES);
    renderer.close();
    expect(peak).toBeGreaterThan(0.01);
    expect(peak).toBeLessThan(1);
    return hash.digest("hex");
  }
  const pcm = capture();
  expect(pcm).toBe(capture());
  expect(pcm).not.toBe(capture(new NoEvents()));
});

test.skipIf(!Bun.which("ffmpeg"))(
  "ten seconds of framed stereo MP3 decode without errors",
  async () => {
    const renderer = await createRenderer(scene, scene.seed, start);
    const chunks: Uint8Array[] = [];
    for (let tick = 0; tick < 100; tick++) {
      const bytes = renderer.render(TICK_FRAMES);
      expect(bytes.length % MP3_FRAME_BYTES).toBe(0);
      for (let i = 0; i < bytes.length; i += MP3_FRAME_BYTES) {
        expect(bytes[i]).toBe(0xff);
        expect(bytes[i + 1] & 0xfe).toBe(0xfa);
      }
      chunks.push(bytes);
    }
    chunks.push(renderer.close());
    const decoded = Bun.spawnSync(
      [
        "ffmpeg",
        "-v",
        "error",
        "-xerror",
        "-i",
        "pipe:0",
        "-f",
        "s16le",
        "pipe:1",
      ],
      { stdin: Buffer.concat(chunks) },
    );
    expect(decoded.stderr.toString()).toBe("");
    expect(decoded.exitCode).toBe(0);
    const frames = decoded.stdout.length / 4;
    expect(frames).toBeGreaterThanOrEqual(10 * SAMPLE_RATE);
    expect(frames).toBeLessThan(10 * SAMPLE_RATE + 2 * 1152);
  },
  20_000,
);
