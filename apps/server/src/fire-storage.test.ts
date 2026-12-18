// Tests for FIRE_ENABLED, /api/config and v1/v2 scene storage.

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  hashMix,
  listPresets,
  PRESETS,
  upgradeAnyScene,
} from "@hold-please/scene";
import { createApp } from "./app";
import { openDatabase } from "./database";
import { describeScene } from "./metadata";
import { createSceneStore } from "./scenes";

const scenesDir = join(import.meta.dir, "../../../tests/fixtures/scenes");
const hashes = JSON.parse(
  readFileSync(join(scenesDir, "hashes.json"), "utf8"),
) as Record<string, { hash: string }>;
const fixtureFiles = readdirSync(scenesDir)
  .filter((file) => file.endsWith(".json") && file !== "hashes.json")
  .sort();

const origin = "https://hold-please.example";
let db: ReturnType<typeof openDatabase>;
let webRoot: string;
let apps: ReturnType<typeof createApp>[] = [];
let logs: ReturnType<typeof spyOn<typeof console, "info">>;

function build(fire: boolean) {
  const app = createApp({
    secret: Buffer.alloc(32).toString("base64"),
    llmModels: ["test"],
    webRoot,
    db,
    publicUrl: new URL(origin),
    trustProxyHops: 1,
    fire,
  });
  apps.push(app);
  return app;
}

function save(app: ReturnType<typeof createApp>, scene: unknown) {
  return app.request("/api/scenes", {
    method: "POST",
    headers: { "X-HP": "1" },
    body: JSON.stringify({ scene }),
  });
}

const fireMix = () => {
  const preset = listPresets().find((entry) => entry.kind === "fire");
  if (!preset) throw new Error("no fire preset");
  return { ...upgradeAnyScene(preset.scene), name: "🔥 Hearth ñ 火" };
};

beforeEach(async () => {
  webRoot = await mkdtemp(join(tmpdir(), "hold-please-fire-"));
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

test("GET /api/config reports capabilities without caching", async () => {
  for (const [fire, layers, versions] of [
    [false, ["rain"], [1]],
    [true, ["rain", "fire"], [1, 2]],
  ] as const) {
    const response = await build(fire).request("/api/config");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      fire,
      layers,
      sceneVersions: versions,
    });
  }
});

test("healthz reports the flag", async () => {
  expect(await (await build(false).request("/healthz")).json()).toMatchObject({
    ok: true,
    fire: false,
    version: "1.0.0",
  });
  expect(await (await build(true).request("/healthz")).json()).toMatchObject({
    fire: true,
  });
});

test("flag off rejects fire layers and keeps v1 behaviour", async () => {
  const app = build(false);
  const response = await save(app, fireMix());
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: "feature_disabled" },
  });
  expect((await save(app, { v: 99 })).status).toBe(400);
  const rain = await save(app, { v: 0, seed: 8, rain: { intensity: 2 } });
  expect(rain.status).toBe(201);
  expect(db.query("SELECT schema_v FROM scenes").values()).toEqual([[1]]);
  const presets = (await (await app.request("/api/presets")).json()) as {
    presets: { kind?: string }[];
  };
  expect(presets.presets.every((preset) => preset.kind === undefined)).toBe(
    true,
  );
});

test("v2 round trip with a multi-byte name, still served when the flag turns off", async () => {
  const on = build(true);
  const mix = fireMix();
  const saved = (await (await save(on, mix)).json()) as { id: string };
  expect(db.query("SELECT schema_v FROM scenes").values()).toEqual([[2]]);
  const again = await save(on, mix);
  expect(await again.json()).toMatchObject({ id: saved.id, created: false });
  const loaded = (await (
    await on.request(`/api/scenes/${saved.id}`)
  ).json()) as {
    scene: { v: number; name: string };
  };
  expect(loaded.scene.v).toBe(2);
  expect(loaded.scene.name).toBe(mix.name);
  const off = build(false);
  expect((await off.request(`/api/scenes/${saved.id}`)).status).toBe(200);
  const page = await off.request(`/s/${saved.id}`);
  expect(await page.text()).toContain("og:description");
  const presets = (await (await on.request("/api/presets")).json()) as {
    presets: { kind: string; layers: string[] }[];
  };
  expect(presets.presets.some((preset) => preset.kind === "fire")).toBe(true);
});

for (const fire of [false, true]) {
  test(`v1 fixtures keep their id, hash and stored form (FIRE_ENABLED=${fire})`, async () => {
    expect(fixtureFiles).toHaveLength(21);
    for (const file of fixtureFiles) {
      const app = build(fire);
      const text = readFileSync(join(scenesDir, file), "utf8");
      const response = await save(app, JSON.parse(text));
      expect(response.status).toBe(201);
      const { id } = (await response.json()) as { id: string };
      const row = db
        .query<
          { hash: string; schema_v: number; scene_json: string },
          [string]
        >("SELECT hash, schema_v, scene_json FROM scenes WHERE id = ?")
        .get(id);
      expect(row).toEqual({
        hash: hashes[file].hash,
        schema_v: 1,
        scene_json: text,
      });
      expect(hashMix(upgradeAnyScene(text))).toBe(hashes[file].hash);
      const loaded = (await (
        await app.request(`/api/scenes/${id}`)
      ).json()) as {
        scene: unknown;
      };
      expect(loaded.scene).toEqual(JSON.parse(text));
    }
  });

  test(`rain-only v2 mixes are accepted (FIRE_ENABLED=${fire})`, async () => {
    const app = build(fire);
    const base = upgradeAnyScene(
      readFileSync(join(scenesDir, "drizzle-leaves.json"), "utf8"),
    );
    const mix = {
      ...base,
      v: 2,
      layers: [{ ...(base as { layers: object[] }).layers[0], gain: -3 }],
    };
    const response = await save(app, mix);
    expect(response.status).toBe(201);
    const { id } = (await response.json()) as { id: string };
    expect(db.query("SELECT schema_v FROM scenes").values()).toEqual([[2]]);
    const loaded = (await (await app.request(`/api/scenes/${id}`)).json()) as {
      scene: { v: number };
    };
    expect(loaded.scene.v).toBe(2);
  });

  test(`/api/presets payload (FIRE_ENABLED=${fire})`, async () => {
    const body = (await (await build(fire).request("/api/presets")).json()) as {
      presets: { id: string }[];
    };
    const rain = Object.entries(PRESETS).map(([id, scene]) => ({
      id,
      name: scene.name,
      blurb: describeScene(scene),
      scene,
    }));
    if (!fire) expect(body.presets).toEqual(rain);
    else
      expect(body.presets.map((p) => p.id)).toEqual(
        expect.arrayContaining(rain.map((p) => p.id)),
      );
  });
}

test("a fire layer rejected with the flag off stores nothing", async () => {
  const app = build(false);
  expect((await save(app, fireMix())).status).toBe(400);
  expect(db.query("SELECT count(*) FROM scenes").values()).toEqual([[0]]);
});

test("flag off: a stored fire scene reads as an unknown id on streams", async () => {
  const app = build(true);
  const { id } = (await (await save(app, fireMix())).json()) as { id: string };
  const off = build(false);
  for (const path of [`/stream/${id}.mp3`, `/stream/${id}?f=opus`]) {
    const response = await off.request(path);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "not_found", message: "Scene not found" },
    });
  }
  const store = createSceneStore(db, Date.now);
  expect(store.load(id)).not.toBeNull();
  expect(store.loadV1(id)).toBeNull();
  expect(store.loadV1("12345678")).toBeNull();
});
