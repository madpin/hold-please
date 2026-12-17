// Timeline HTTP contract and shared cache behavior.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import {
  createDefaultScene,
  DIRECTOR_VERSION,
  directorSlice,
} from "@hold-please/scene";
import { createApp } from "./app";
import { openDatabase } from "./database";
import { TimelineCache } from "./director-timeline";

const scene = createDefaultScene(42);
const slice = directorSlice(scene);
const dv = DIRECTOR_VERSION;
const path = "/api/director/timeline";
const payload = { slice, dv, fromSec: 0, durSec: 300 };
const headers = { "X-HP": "1", "Content-Type": "application/json" };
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

const post = (body: unknown, requestHeaders = headers, ip = "127.0.0.1") =>
  app.request(
    path,
    { method: "POST", headers: requestHeaders, body: JSON.stringify(body) },
    { socketAddress: ip },
  );

test("validates the documented schema, CSRF, version, and body size", async () => {
  for (const body of [
    { ...payload, fromSec: -1 },
    { ...payload, fromSec: 1e100 },
    { ...payload, durSec: 600.001 },
    { ...payload, durSec: 0 },
    { ...payload, slice: { ...slice, arcMin: 0 } },
    { ...payload, slice: { ...slice, seed: -1 } },
    { ...payload, slice: { ...slice, evolution: "heavy" } },
    { ...payload, slice: { ...slice, windCoupling: 1 } },
  ]) {
    expect((await post(body)).status).toBe(400);
  }
  expect((await post(payload, { ...headers, "X-HP": "" })).status).toBe(403);
  expect((await post({ ...payload, extra: "x".repeat(1024) })).status).toBe(
    413,
  );
  const mismatch = await post({ ...payload, dv: dv + 1 });
  expect(mismatch.status).toBe(409);
  expect(await mismatch.json()).toMatchObject({
    error: { code: "director_version" },
  });
  expect((await post({ ...payload, durSec: 600 })).status).toBe(200);
});

test("idempotent POST has a stable ETag and spends the per-IP bucket", async () => {
  const first = await post(payload);
  const second = await post(payload);
  expect(first.headers.get("Cache-Control")).toBe("no-store");
  expect(first.headers.get("ETag")).toMatch(/^"[0-9a-f]{64}"$/);
  expect(second.headers.get("ETag")).toBe(first.headers.get("ETag"));
  expect(await second.text()).toBe(await first.text());
  for (let i = 2; i < 120; i++) expect((await post(payload)).status).toBe(200);
  expect((await post(payload)).status).toBe(429);
  expect((await post(payload, headers, "127.0.0.2")).status).toBe(200);
});

test("LRU refreshes hits and evicts by entry count and serialized size", () => {
  const cache = new TimelineCache(2, 1_000_000);
  const a = cache.get(slice, dv, 0, 300);
  const b = cache.get(slice, dv, 300, 300);
  expect(cache.get(slice, dv, 0, 300)).toBe(a);
  cache.get(slice, dv, 600, 300);
  expect(cache.get(slice, dv, 0, 300)).toBe(a);
  expect(cache.get(slice, dv, 300, 300)).not.toBe(b);
  expect(cache.get({ ...slice, seed: 43 }, dv, 0, 300)).not.toBe(a);
  expect(cache.get(slice, dv, 0, 299)).not.toBe(a);
  expect(() => cache.get(slice, dv + 1, 0, 300)).toThrow(RangeError);

  const byteCapped = new TimelineCache(256, a.bytes + b.bytes - 1);
  const old = byteCapped.get(slice, dv, 0, 300);
  byteCapped.get(slice, dv, 300, 300);
  expect(byteCapped.get(slice, dv, 0, 300)).not.toBe(old);
  const uncached = new TimelineCache(256, 1);
  expect(uncached.get(slice, dv, 0, 300)).not.toBe(
    uncached.get(slice, dv, 0, 300),
  );
});

test("route and real broadcast share cached chunks at the stream's seed and offset", async () => {
  const offset = 470.25;
  const seed = scene.seed + 1;
  const load = spyOn(TimelineCache.prototype, "get");
  try {
    expect(
      (await post({ ...payload, slice: { ...slice, seed }, fromSec: 300 }))
        .status,
    ).toBe(200);
    const saved = await app.request("/api/scenes", {
      method: "POST",
      headers,
      body: JSON.stringify({ scene }),
    });
    expect(saved.status).toBe(201);
    const { id } = (await saved.json()) as { id: string };
    const streamed = await app.request(
      `/stream/${id}?seed=${seed}&t=${offset}`,
    );
    expect(streamed.status).toBe(200);
    await streamed.body?.cancel();
    expect(load).toHaveBeenLastCalledWith({ ...slice, seed }, dv, 300, 300);
    expect(load.mock.results[1].value).toBe(load.mock.results[0].value);
  } finally {
    load.mockRestore();
  }
});
