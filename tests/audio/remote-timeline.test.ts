// In-process HTTP director parity and engine rendering across source switches.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createApp } from "../../apps/server/src/app";
import { openDatabase } from "../../apps/server/src/database";
import { RemoteTimeline } from "../../apps/web/src/audio/RemoteTimeline";
import { LocalTimeline } from "../../apps/web/src/audio/timeline";
import { Engine } from "../../packages/engine/src/index";
import {
  createDefaultScene,
  type DirectorSlice,
  directorSlice,
  type TimelineChunk,
} from "../../packages/scene/src/index";

const scene = createDefaultScene(42);
const slice = directorSlice(scene);
const origin = new URL("https://hold-please.example");
let now: number;
let db: ReturnType<typeof openDatabase>;
let app: ReturnType<typeof createApp>;
let log: ReturnType<typeof spyOn<typeof console, "info">>;

beforeEach(() => {
  now = 0;
  db = openDatabase(":memory:");
  log = spyOn(console, "info").mockImplementation(() => {});
  app = createApp({
    db,
    now: () => now,
    publicUrl: origin,
    secret: Buffer.alloc(32).toString("base64"),
    webRoot: ".",
    llmModels: ["test"],
    trustProxyHops: 0,
  });
});

afterEach(() => {
  app.stopTimers();
  db.close();
  log.mockRestore();
});

test("real Hono responses match local director chunks for 1000 inputs", async () => {
  const local = new LocalTimeline();
  const received = new Set<unknown>();
  const remote = new RemoteTimeline(async (url, init) => {
    const response = await app.request(url, init);
    expect(response.status).toBe(200);
    const decode = response.json.bind(response);
    Object.defineProperty(response, "json", {
      value: async () => {
        const chunk = await decode();
        received.add(chunk);
        return chunk;
      },
    });
    return response;
  });
  const profiles = ["static", "building", "passing", "random"] as const;
  const rng = new Bun.CryptoHasher("sha256");
  for (let i = 0; i < 1000; i++) {
    now += 500;
    const seed = rng.copy().update(String(i)).digest().readUInt32LE();
    const input: DirectorSlice = {
      seed,
      arcMin: 5 + (seed % 17500) / 100,
      evolution: profiles[i % profiles.length],
      loop: i % 3 === 0,
    };
    const from = (seed % 36000) + 0.125;
    const chunk = await remote.load(input, from);
    expect(received.delete(chunk)).toBe(true);
    expect(chunk).toEqual(local.load(input, from));
  }
}, 15_000);

test("real remote → local → remote switches preserve engine PCM", async () => {
  const local = new LocalTimeline();
  const statuses: number[] = [];
  const remote = new RemoteTimeline(async (url, init) => {
    const request = JSON.parse(String(init.body));
    if (request.fromSec === 300) request.dv++;
    const response = await app.request(url, {
      ...init,
      body: JSON.stringify(request),
    });
    statuses.push(response.status);
    return response;
  });
  const starts = [0, 300, 600];
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  let mixed: TimelineChunk[];
  try {
    mixed = await Promise.all(starts.map((from) => remote.load(slice, from)));
    expect(statuses.sort()).toEqual([200, 200, 409]);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }

  const baseline = starts.map((from) => local.load(slice, from));
  function capture(chunks: TimelineChunk[]) {
    const rate = 8000;
    const engine = new Engine({
      sampleRate: rate,
      seed: scene.seed,
      quality: 0,
    });
    engine.setScene(scene, 0);
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    const hash = new Bun.CryptoHasher("sha256");
    engine.pushTimeline(chunks[0]);
    let next = 1;
    for (let frame = 0; frame < 610 * rate; frame += left.length) {
      if (next < chunks.length && frame >= (chunks[next].t0 - 60) * rate)
        engine.pushTimeline(chunks[next++]);
      engine.render(left, right, left.length);
      hash.update(left).update(right);
    }
    return hash.digest("hex");
  }
  expect(capture(mixed)).toBe(capture(baseline));
}, 25_000);

test("playback can load its next chunk after the HTTP server stops", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: app.fetch,
  });
  const url = server.url;
  const local = new LocalTimeline();
  const remote = new RemoteTimeline((path, init) =>
    fetch(new URL(path, url), init),
  );
  try {
    expect(await remote.load(slice, 0)).toEqual(local.load(slice, 0));
  } finally {
    await server.stop(true);
  }
  expect(await remote.load(slice, 300)).toEqual(local.load(slice, 300));
});
