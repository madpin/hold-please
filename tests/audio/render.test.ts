// End-to-end audio determinism, safety, loudness, and control response.
import { expect, test } from "bun:test";
import {
  LIMITER_CEILING,
  LIMITER_KNEE,
  limit,
} from "../../packages/engine/src/gain-staging";
import {
  Engine,
  type EngineEvent,
  Rng,
  writeWav,
} from "../../packages/engine/src/index";
import {
  createDefaultScene,
  PRESETS,
  type Scene,
} from "../../packages/scene/src/index";
import { centroid, levels } from "../../tools/audio-analysis";

const rate = 48000;
const defaultScene = createDefaultScene(1);

function render(scene: Scene, frames = 2 * rate, block = frames) {
  const engine = new Engine({ sampleRate: rate, seed: scene.seed });
  engine.setScene(scene, 0);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let offset = 0; offset < frames; offset += block) {
    const end = Math.min(offset + block, frames);
    engine.render(
      left.subarray(offset, end),
      right.subarray(offset, end),
      end - offset,
    );
  }
  expect(engine.timeSec).toBe(frames / rate);

  return { left, right };
}

function sha(left: Float32Array, right: Float32Array): string {
  return new Bun.CryptoHasher("sha256")
    .update(writeWav(left, right, rate))
    .digest("hex");
}

test("same seed matches a two-second golden PCM WAV and different seeds differ", () => {
  const a = render(defaultScene);
  const b = render(defaultScene);
  const c = render({ ...defaultScene, seed: 2 });
  expect(Buffer.from(a.left.buffer).equals(Buffer.from(b.left.buffer))).toBe(
    true,
  );
  expect(Buffer.from(a.right.buffer).equals(Buffer.from(b.right.buffer))).toBe(
    true,
  );
  expect(sha(a.left, a.right)).toBe(
    "52d36871423f39a6ac5a5221f234d16618f9959250347b8f3fbbc937d2f8e488",
  );
  expect(sha(a.left, a.right)).not.toBe(sha(c.left, c.right));
});

test("partial blocks render bit-exactly for chunk sizes 1, 100, 128 and 1000", () => {
  const frames = 10037;
  const reference = render(defaultScene, frames);
  for (const block of [1, 100, 128, 1000]) {
    const { left, right } = render(defaultScene, frames, block);
    expect(
      Buffer.from(left.buffer).equals(Buffer.from(reference.left.buffer)),
    ).toBe(true);
    expect(
      Buffer.from(right.buffer).equals(Buffer.from(reference.right.buffer)),
    ).toBe(true);
  }
});

test("ten minutes of random rain and surface sweeps stay finite and below -1 dBFS", () => {
  const rng = new Rng(90210);
  const left = new Float32Array(4001);
  const right = new Float32Array(left.length);
  const engine = new Engine({ sampleRate: rate, seed: defaultScene.seed });
  engine.setScene(defaultScene, 0);
  let peak = 0;
  let frames = 600 * rate;
  while (frames > 0) {
    engine.setParams(
      {
        rain: {
          intensity: rng.uniform(),
          distance: rng.uniform(),
          width: rng.uniform(),
          closeness: rng.uniform(),
          dropSize: 0.5 + 1.5 * rng.uniform(),
        },
        surfaces: {
          water: rng.uniform(),
          plants: rng.uniform(),
          asphalt: rng.uniform(),
          window: rng.uniform(),
          metal: rng.uniform(),
          canvas: rng.uniform(),
          umbrella: rng.uniform(),
          wood: rng.uniform(),
          gutter: rng.uniform(),
        },
        master: { tone: 2 * rng.uniform() - 1 },
      },
      rng.uniform(),
    );
    const count = Math.min(frames, left.length);
    engine.render(left, right, count);
    for (let i = 0; i < count; i++) {
      const l = Math.abs(left[i]);
      const r = Math.abs(right[i]);
      if (!(l === 0 || l >= 1e-30) || !(r === 0 || r >= 1e-30))
        throw new Error(
          `Invalid or denormal-sized output at frame ${frames - i}`,
        );
      peak = Math.max(peak, l, r);
    }
    frames -= count;
  }
  expect(engine.timeSec).toBe(600);
  expect(peak).toBeLessThan(10 ** (-1 / 20));
}, 30_000);

test("limiter is linear at the knee, symmetric, and bounded for large signals", () => {
  expect(limit(LIMITER_KNEE)).toBe(LIMITER_KNEE);
  expect(limit(0.75)).toBeLessThan(0.75);
  expect(limit(0.75)).toBeGreaterThan(LIMITER_KNEE);
  expect(limit(-0.75)).toBe(-limit(0.75));
  expect(Math.fround(limit(50))).toBeLessThanOrEqual(LIMITER_CEILING);
});

test("render reuses the caller's Float32Array storage without sustained heap growth", () => {
  const engine = new Engine({ sampleRate: rate, seed: 5 });
  engine.setParams(
    {
      surfaces: {
        window: 1,
        metal: 1,
        canvas: 1,
        umbrella: 1,
        wood: 1,
        gutter: 1,
      },
    },
    0,
  );
  const shared = new Float32Array(256);
  const left = shared.subarray(0, 128);
  const right = shared.subarray(128);
  const storage = shared.buffer;
  for (let i = 0; i < 2048; i++) engine.render(left, right, 128);
  Bun.gc(true);
  const before = process.memoryUsage();
  for (let i = 0; i < 30000; i++) engine.render(left, right, 128);
  const after = process.memoryUsage();
  expect(engine.drops.primaryCount).toBeGreaterThan(0);
  expect(left.buffer).toBe(storage);
  expect(right.buffer).toBe(storage);
  expect(left[0]).toBe(shared[0]);
  expect(right[0]).toBe(shared[128]);
  expect(shared.some((sample) => sample !== 0)).toBe(true);
  expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(64 * 1024);
  expect(after.heapUsed - before.heapUsed).toBeLessThan(512 * 1024);
}, 30_000);

test("default loudness and every preset's RMS window and peak are measured", () => {
  const { left, right } = render(defaultScene, 6 * rate);
  const stats = levels(left, right);
  expect(stats.rms).toBeGreaterThanOrEqual(-24);
  expect(stats.rms).toBeLessThanOrEqual(-20);

  for (const scene of Object.values(PRESETS)) {
    const { left, right } = render(scene, 6 * rate);
    const stats = levels(left, right);
    expect(stats.peak).toBeLessThan(-1);
    expect(stats.rms).toBeLessThanOrEqual(-16);
    // Beyond ~170 m (distance > 0.7) the far-rain level law keeps falling with distance
    // (monotone non-increasing), so those presets get a 2 dB lower floor.
    expect(stats.rms).toBeGreaterThanOrEqual(
      scene.rain.distance > 0.7 ? -28 : -26,
    );
  }
});

test("distance darkens rain, intensity raises RMS, and tone tilts the spectrum", () => {
  function measure(rain: Partial<Scene["rain"]>, tone = 0) {
    const { left, right } = render(
      {
        ...defaultScene,
        rain: { ...defaultScene.rain, ...rain },
        master: { tone },
      },
      6 * rate,
    );
    return { ...levels(left, right), centroid: centroid(left, right, rate) };
  }
  const near = measure({ distance: 0 });
  const mid = measure({ distance: 0.4 });
  const far = measure({ distance: 0.8 });
  expect(near.centroid).toBeGreaterThan(mid.centroid);
  expect(mid.centroid).toBeGreaterThan(far.centroid);
  expect(measure({ intensity: 0.9 }).rms).toBeGreaterThan(
    measure({ intensity: 0.1 }).rms + 6,
  );
  expect(measure({}, 1).centroid).toBeGreaterThan(
    measure({}, -1).centroid + 500,
  );
});

test("zero width is mono and full width is decorrelated", () => {
  const narrow = render({
    ...defaultScene,
    rain: { ...defaultScene.rain, width: 0 },
  });
  expect(
    Buffer.from(narrow.left.buffer).equals(Buffer.from(narrow.right.buffer)),
  ).toBe(true);
  const { left, right } = render({
    ...defaultScene,
    rain: { ...defaultScene.rain, distance: 0, width: 1 },
  });
  let dot = 0;
  let ll = 0;
  let rr = 0;
  for (let i = 0; i < left.length; i++) {
    dot += left[i] * right[i];
    ll += left[i] ** 2;
    rr += right[i] ** 2;
  }
  expect(Math.abs(dot / Math.sqrt(ll * rr))).toBeLessThan(0.15);
});

test("an intensity and distance step adds no click at a block boundary", () => {
  const quiet = {
    ...defaultScene,
    rain: { ...defaultScene.rain, intensity: 0.1, distance: 0.9 },
  };
  const changed = new Engine({ sampleRate: rate, seed: quiet.seed });
  const reference = new Engine({ sampleRate: rate, seed: quiet.seed });
  const l = new Float32Array(16384);
  const r = new Float32Array(l.length);
  const ref = new Float32Array(l.length);
  for (const engine of [changed, reference]) {
    engine.setScene(quiet, 0);
    engine.render(l, r, l.length);
  }
  const last = l.at(-1) ?? 0;
  changed.setParams({ rain: { intensity: 1, distance: 0 } });
  changed.render(l, r, l.length);
  reference.render(ref, r, l.length);
  expect(Math.abs(l[0] - ref[0])).toBeLessThan(0.001);
  let maxJump = Math.abs(l[0] - last);
  for (let i = 1; i < l.length; i++)
    maxJump = Math.max(maxJump, Math.abs(l[i] - l[i - 1]));
  // The absolute bound on rain noise tracks the calibrated bus level.
  expect(maxJump).toBeLessThan(0.267);
  expect(levels(l, l).rms).toBeGreaterThan(levels(ref, ref).rms + 5);
});

test("invalid patches are ignored and a scene set before playback has no ramp", () => {
  const scene = {
    ...defaultScene,
    rain: { ...defaultScene.rain, intensity: 0.9 },
  };
  const snapped = new Engine({ sampleRate: rate, seed: 7 });
  snapped.setScene(scene);
  const reference = new Engine({ sampleRate: rate, seed: 7 });
  reference.setScene(scene, 0);
  const a = [new Float32Array(4096), new Float32Array(4096)];
  const b = [new Float32Array(4096), new Float32Array(4096)];
  snapped.render(a[0], a[1], 4096);
  reference.render(b[0], b[1], 4096);
  expect(a[0]).toEqual(b[0]);

  snapped.setParams({ rain: { intensity: Number.NaN } }, Number.NaN);
  snapped.render(a[0], a[1], 4096);
  expect(a[0].every(Number.isFinite)).toBe(true);
});

test("surface weight edits preserve the impact tail across the block boundary", () => {
  const ref = new Engine({ sampleRate: rate, seed: 1 }),
    edited = new Engine({ sampleRate: rate, seed: 1 });
  const l = new Float32Array(32768),
    r = l.slice();
  for (const engine of [ref, edited]) {
    engine.setParams({
      rain: { intensity: 1, closeness: 1, distance: 0 },
      surfaces: { plants: 1, asphalt: 0, water: 0 },
    });
    engine.render(l, r, l.length);
  }
  edited.setParams({ surfaces: { plants: 0, asphalt: 1 } });
  edited.render(l, r, 128);
  const a = l[0];
  ref.render(l, r, 128);
  expect(Math.abs(l[0] - a)).toBeLessThan(0.001);
  expect(edited.drops.mix.centroid).toBeGreaterThan(3500);
  expect(edited.drops.mix.centroid).toBeLessThan(3650);
});

test("modal surfaces stay finite when width exceeds the scene range", () => {
  const engine = new Engine({ sampleRate: rate, seed: 1, solo: "metal" });
  engine.setParams(
    { rain: { intensity: 1, closeness: 1, distance: 0, width: 1.2 } },
    0,
  );
  const l = new Float32Array(128);
  const r = new Float32Array(128);
  for (let i = 0; i < 1000; i++) {
    engine.render(l, r, 128);
    for (let j = 0; j < 128; j++) {
      expect(Number.isFinite(l[j])).toBe(true);
      expect(Number.isFinite(r[j])).toBe(true);
    }
  }
});

test("window hits carry sample-clock time and stereo position, capped at 30 per second", () => {
  const engine = new Engine({ sampleRate: rate, seed: 1, solo: "window" });
  engine.setParams(
    { rain: { intensity: 1, closeness: 1, distance: 0, width: 0.6 } },
    0,
  );
  const buffer = new Float32Array(93);
  const events: EngineEvent[] = [];
  for (let frame = 0; frame < 2 * rate; frame += buffer.length) {
    engine.render(buffer, buffer, buffer.length);
    const start = events.length;
    engine.drainEvents(events);
    for (let i = start; i < events.length; i++) {
      const hit = events[i];
      expect(hit.frame).toBeWithin(frame, frame + buffer.length);
      expect(hit.type).toBe("glassHit");
      if (hit.type !== "glassHit") throw new Error("Expected a glass hit");
      expect(hit.pan).toBeWithin(-0.6, 0.6);
      expect(hit.x).toBe((1 + (hit.pan ?? NaN)) / 2);
      if (i >= 30)
        expect(hit.frame - events[i - 30].frame).toBeGreaterThanOrEqual(rate);
    }
  }
  expect(events.length).toBeGreaterThan(30);
});

test("all-surface audio and visual events agree across render chunk sizes", () => {
  function run(chunk: number) {
    const engine = new Engine({ sampleRate: rate, seed: 33 });
    engine.setParams(
      {
        surfaces: {
          water: 1,
          plants: 1,
          asphalt: 1,
          window: 1,
          metal: 1,
          canvas: 1,
          umbrella: 1,
          wood: 1,
          gutter: 1,
        },
        rain: { intensity: 1, closeness: 1, distance: 0 },
      },
      0,
    );
    engine.triggerStrike(
      { u: 0, z: 0, beta: 1, bearing: 0, strokes: 1, seed: 12 },
      0.1,
    );
    const l = new Float32Array(2 * rate),
      r = l.slice();
    const events: EngineEvent[] = [];
    for (let n = 0; n < l.length; n += chunk) {
      const count = Math.min(chunk, l.length - n);
      engine.render(l.subarray(n, n + count), r.subarray(n, n + count), count);
      engine.drainEvents(events);
    }
    return { sha: sha(l, r), events: events.sort((a, b) => a.frame - b.frame) };
  }
  expect(run(2 * rate)).toEqual(run(93));
});
