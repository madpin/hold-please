// /stream with v2 scenes: rain-only parity, fire gated by FIRE_ENABLED, capacity 503.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listPresets, type Mix, upgradeAnyScene } from "@hold-please/scene";
import { createApp } from "../app";
import { openDatabase } from "../database";

let db: ReturnType<typeof openDatabase>;
let webRoot: string;
let apps: ReturnType<typeof createApp>[] = [];
let logs: ReturnType<typeof spyOn<typeof console, "info">>;

beforeEach(async () => {
  webRoot = await mkdtemp(join(tmpdir(), "hold-please-layers-"));
  await writeFile(join(webRoot, "index.html"), "<html><head></head></html>");
  db = openDatabase(":memory:");
  logs = spyOn(console, "info").mockImplementation(() => {});
});

afterEach(async () => {
  for (const app of apps) app.stopTimers();
  apps = [];
  db.close();
  logs.mockRestore();
  await rm(webRoot, { recursive: true, force: true });
});

function build(options: { fire: boolean; maxRenders?: number }) {
  const app = createApp({
    secret: Buffer.alloc(32).toString("base64"),
    llmModels: ["test"],
    webRoot,
    db,
    publicUrl: new URL("https://hold-please.example"),
    trustProxyHops: 1,
    ...options,
  });
  apps.push(app);
  return app;
}

async function save(app: ReturnType<typeof createApp>, scene: unknown) {
  const response = await app.request("/api/scenes", {
    method: "POST",
    headers: { "X-HP": "1" },
    body: JSON.stringify({ scene }),
  });
  expect(response.status).toBeLessThan(300);
  return ((await response.json()) as { id: string }).id;
}

const preset = (id: string) =>
  upgradeAnyScene(listPresets().find((p) => p.id === id)?.scene as object);
const rainV2 = (): Mix => {
  const mix = preset("mix/hearth-rain");
  return { ...mix, layers: [{ ...mix.layers[0], gain: 0.1 }] as Mix["layers"] };
};

async function firstBytes(response: Response) {
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const { value } = await reader.read();
  await reader.cancel();
  return value?.length ?? 0;
}

test("a fire scene streams audio when the flag is on and reads as unknown when off", async () => {
  const on = build({ fire: true });
  const id = await save(on, preset("fire/wood-hearth"));
  const response = await on.request(`/stream/${id}.mp3`);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("audio/mpeg");
  expect(await firstBytes(response)).toBeGreaterThan(0);

  const off = build({ fire: false });
  const missing = await off.request("/stream/12345678.mp3");
  const gated = await off.request(`/stream/${id}.mp3`);
  expect(gated.status).toBe(404);
  expect(await gated.json()).toEqual(await missing.json());
});

test("a v2 rain-only scene streams and shares the v1 capacity answer", async () => {
  const app = build({ fire: false, maxRenders: 1 });
  const v2 = await save(app, rainV2());
  const v1 = await save(app, { v: 1, name: "other", seed: 5 });
  const first = await app.request(`/stream/${v2}.mp3`);
  expect(first.status).toBe(200);
  const second = await app.request(`/stream/${v1}.mp3`);
  expect(second.status).toBe(503);
  expect(second.headers.get("retry-after")).toBe("30");
  expect(await second.json()).toMatchObject({ error: { code: "at_capacity" } });
  await first.body?.cancel();
});

test("a fire stream counts its cost against MAX_RENDER_UNITS", async () => {
  const app = createApp({
    secret: Buffer.alloc(32).toString("base64"),
    llmModels: ["test"],
    webRoot,
    db,
    publicUrl: new URL("https://hold-please.example"),
    trustProxyHops: 1,
    fire: true,
    maxRenders: 5,
    maxRenderUnits: 1,
  });
  apps.push(app);
  const layered = await save(app, preset("mix/hearth-rain"));
  const rain = await save(app, { v: 1, name: "r", seed: 5 });
  const over = await app.request(`/stream/${layered}.mp3`);
  expect(over.status).toBe(503);
  expect(over.headers.get("retry-after")).toBe("30");
  const ok = await app.request(`/stream/${rain}.mp3`);
  expect(ok.status).toBe(200);
  await ok.body?.cancel();
});
