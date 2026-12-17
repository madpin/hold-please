// Tests for Hono health, static assets and SPA fallback.

import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as scenePackage from "@hold-please/scene";
import { version } from "../package.json";
import { createApp } from "./app";
import { openDatabase } from "./database";

const DAY = 86_400_000;
const origin = "https://hold-please.example";
const html =
  '<!doctype html><html><head><title>hold-please</title><meta property="og:title" content="default"></head><body></body></html>';
const csp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
let db: ReturnType<typeof openDatabase>;
let app: ReturnType<typeof createApp>;
let webRoot: string;
let time: number;
let log: ReturnType<typeof spyOn<typeof console, "info">>;

beforeEach(async () => {
  time = 400 * DAY;
  webRoot = await mkdtemp(join(tmpdir(), "hold-please-static-"));
  await writeFile(join(webRoot, "index.html"), html);
  db = openDatabase(":memory:");
  log = spyOn(console, "info").mockImplementation(() => {});
  app = createApp({
    secret: Buffer.alloc(32).toString("base64"),
    llmModels: ["test"],
    webRoot,
    db,
    publicUrl: new URL(origin),
    trustProxyHops: 1,
    now: () => time,
  });
});

afterEach(async () => {
  app.stopTimers();
  db.close();
  log.mockRestore();
  await rm(webRoot, { recursive: true, force: true });
});

function post(
  scene: unknown,
  headers: Record<string, string> = { "X-HP": "1" },
) {
  return app.request("/api/scenes", {
    method: "POST",
    headers,
    body: JSON.stringify({ scene }),
  });
}

function expectSecurity(response: Response) {
  expect(response.headers.get("content-security-policy")).toBe(csp);
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("referrer-policy")).toBe(
    "strict-origin-when-cross-origin",
  );
  expect(response.headers.get("permissions-policy")).toBe("autoplay=(self)");
  expect(
    [...response.headers.keys()].some((name) =>
      name.startsWith("access-control-allow-"),
    ),
  ).toBe(false);
}

test("serves the health endpoint, the SPA and static assets with appropriate caching", async () => {
  await mkdir(join(webRoot, "assets"));
  await Promise.all([
    writeFile(join(webRoot, "index.html"), html),
    writeFile(join(webRoot, "assets", "index-ABCdef09.js"), "export {};"),
    writeFile(join(webRoot, "assets", "plain.txt"), "plain"),
  ]);
  const health = await app.request("/healthz");
  expect(health.status).toBe(200);
  expectSecurity(health);
  expect(health.headers.get("cache-control")).toBe("no-store");
  expect(await health.json()).toEqual({
    ok: true,
    version,
    db: true,
    renders: 0,
  });

  for (const path of [
    "/",
    "/index.html",
    "/example/route",
    "/llm/callback?code=example&state=state",
  ]) {
    const response = await app.request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(await response.text()).toBe(html);
  }

  const asset = await app.request("/assets/index-ABCdef09.js");
  expect(asset.status).toBe(200);
  expect(asset.headers.get("cache-control")).toBe(
    "public, max-age=31536000, immutable",
  );
  expect(await asset.text()).toBe("export {};");

  const plain = await app.request("/assets/plain.txt");
  expect(plain.status).toBe(200);
  expect(plain.headers.get("cache-control")).toBe("no-cache");

  expect((await app.request("/assets/missing.js")).status).toBe(404);
});

test("health returns 503 when its SQLite query fails", async () => {
  db.run("DROP TABLE scenes");
  const response = await app.request("/healthz");
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ ok: false, db: false });
  expectSecurity(response);
});

test("presets include scene descriptions and cache for one hour", async () => {
  const response = await app.request("/api/presets");
  expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
  const { presets } = (await response.json()) as { presets: unknown[] };
  expect(presets).toHaveLength(Object.keys(scenePackage.PRESETS).length);
  expect(presets[0]).toEqual({
    id: "drizzle-leaves",
    name: "Drizzle on Leaves",
    blurb: "Light rain, plants.",
    scene: scenePackage.PRESETS["drizzle-leaves"],
  });
});

test("saves upgraded scenes, deduplicates canonical inputs including names, and loads with immutable caching", async () => {
  const input = { v: 0, name: "Storm", seed: 8, rain: { intensity: 2 } };
  const response = await post(input, { "X-HP": "1", Origin: origin });
  expect(response.status).toBe(201);
  const saved = (await response.json()) as {
    id: string;
    url: string;
    shareUrl: string;
    created: boolean;
  };
  expect(saved).toEqual({
    id: expect.stringMatching(/^[1-9A-HJ-NP-Za-km-z]{8}$/),
    created: true,
    url: `/s/${saved.id}`,
    shareUrl: `${origin}/s/${saved.id}`,
  });
  const scene = scenePackage.upgradeScene(input);
  const duplicate = await post(scene);
  expect(duplicate.status).toBe(200);
  expect(await duplicate.json()).toEqual({ ...saved, created: false });
  expect(
    (
      (await (await post({ ...scene, name: "Another storm" })).json()) as {
        id: string;
      }
    ).id,
  ).not.toBe(saved.id);

  const path = `/api/scenes/${saved.id}`;
  const loaded = await app.request(path);
  expect(loaded.status).toBe(200);
  expect(await loaded.json()).toEqual({ id: saved.id, scene });
  expect(loaded.headers.get("cache-control")).toBe(
    "public, max-age=31536000, immutable",
  );
  const etag = loaded.headers.get("etag");
  expect(etag).toBeTruthy();
  const cached = await app.request(path, {
    headers: { "If-None-Match": etag ?? "" },
  });
  expect(cached.status).toBe(304);
  expect(cached.headers.get("cache-control")).toBe(
    "public, max-age=31536000, immutable",
  );
  expectSecurity(cached);
});

test("validates ids, upgrades stored legacy JSON, and touches scenes at most once per 24 hours", async () => {
  const json = '{"v":0,"seed":91}';
  db.run(
    "INSERT INTO scenes VALUES ('12345678', 'legacy', 0, ?, 'Rain', 0, ?)",
    [json, time / 1000],
  );
  const seen = () => db.query("SELECT last_seen_at FROM scenes").values();
  const firstSeen = seen();
  time += DAY - 1;
  const legacy = await app.request("/api/scenes/12345678");
  expect(await legacy.json()).toEqual({
    id: "12345678",
    scene: scenePackage.upgradeScene(json),
  });
  expect(seen()).toEqual(firstSeen);
  time += 1;
  await app.request("/api/scenes/12345678");
  expect(seen()).toEqual([[time / 1000]]);
  expect(db.query("SELECT scene_json FROM scenes").values()).toEqual([[json]]);
  for (const id of ["00000000", "123", "87654321"]) {
    const response = await app.request(`/api/scenes/${id}`);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "not_found" },
    });
  }
});

test("rejects invalid envelopes, unsupported versions, and 16 KB body overflows", async () => {
  for (const scene of [undefined, null, [], "string", { v: 99 }]) {
    expect((await post(scene)).status).toBe(400);
  }
  const bytes = JSON.stringify({ scene: { name: "x".repeat(16 * 1024) } });
  for (const headers of [
    { "X-HP": "1" },
    { "X-HP": "1", "Content-Length": String(bytes.length) },
  ]) {
    const response = await app.request("/api/scenes", {
      method: "POST",
      headers: new Headers(
        Object.entries(headers).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
      body: bytes,
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      error: { code: "body_too_large" },
    });
    expectSecurity(response);
  }
});

test("rejects canonical scenes over 8 KB in UTF-8 bytes", async () => {
  // The current fixed schema cannot reach 8 KB after normalization.
  const canonical = spyOn(scenePackage, "canonicalSceneJSON").mockReturnValue(
    JSON.stringify("é".repeat(4096)),
  );
  try {
    const response = await post({ seed: 1 });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      error: { code: "scene_too_large" },
    });
    expect(db.query("SELECT count(*) FROM scenes").values()).toEqual([[0]]);
  } finally {
    canonical.mockRestore();
  }
});

test("refuses new scenes at capacity and still returns existing ids", async () => {
  const response = await post({ seed: 1 });
  const { id } = (await response.json()) as { id: string };
  db.run(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<199999)
    INSERT INTO scenes SELECT 'id' || n, 'hash' || n, 1, '{}', 'Rain', 0, 0 FROM seq`);
  expect((await post({ seed: 2 })).status).toBe(503);
  expect(await (await post({ seed: 1 })).json()).toMatchObject({
    id,
    created: false,
  });
});

test("guards all API mutations and returns JSON for unknown API routes without CORS headers", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    for (const headers of [
      new Headers(),
      new Headers({ "X-HP": "1", Origin: "https://foreign.example" }),
      new Headers({ "X-HP": "1", Origin: "" }),
    ]) {
      const response = await app.request("/api/future", { method, headers });
      expect(response.status).toBe(403);
      expectSecurity(response);
    }
    expect(
      (await app.request("/api/future", { method, headers: { "X-HP": "1" } }))
        .status,
    ).toBe(404);
  }
  for (const path of ["/api", "/api/unknown"]) {
    const response = await app.request(path, {
      method: "OPTIONS",
      headers: { Origin: "https://foreign.example" },
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { code: "not_found" },
    });
    expectSecurity(response);
  }
});

test("rate limits saves and reads independently per client IP and supplies Retry-After", async () => {
  const save = (forwarded: string) =>
    post({ seed: 1 }, { "X-HP": "1", "X-Forwarded-For": forwarded });
  for (let i = 0; i < 20; i++) expect((await save("192.0.2.1")).ok).toBe(true);
  const limitedSave = await save("192.0.2.2, 192.0.2.1");
  expect(limitedSave.status).toBe(429);
  expect(limitedSave.headers.get("retry-after")).toBe("180");
  expect(await limitedSave.json()).toMatchObject({
    error: { code: "rate_limited" },
  });
  expect((await save("192.0.2.2")).status).toBe(200);
  for (let i = 0; i < 120; i++) {
    const response = await app.request("/api/scenes/12345678", undefined, {
      socketAddress: "192.0.2.3",
    });
    expect(response.status).toBe(404);
  }
  const limitedRead = await app.request("/api/scenes/12345678", undefined, {
    socketAddress: "192.0.2.3",
  });
  expect(limitedRead.status).toBe(429);
  expect(limitedRead.headers.get("retry-after")).toBe("1");
  time += 500;
  expect(
    (
      await app.request("/api/scenes/12345678", undefined, {
        socketAddress: "192.0.2.3",
      })
    ).status,
  ).toBe(404);
});

test("share pages count against the scene-read quota", async () => {
  const request = () =>
    app.request("/s/12345678", undefined, { socketAddress: "192.0.2.4" });
  for (let i = 0; i < 120; i++) expect((await request()).status).toBe(404);
  const limited = await request();
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBe("1");
  expectSecurity(limited);
});

test("share pages inject escaped title and OG metadata based on the saved scene", async () => {
  const name = '<script>alert("x")</script> & $&';
  const { url } = (await (
    await post({
      name,
      seed: 1,
      rain: { intensity: 0.9 },
      surfaces: { metal: 1 },
    })
  ).json()) as { url: string };
  const response = await app.request(url);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("public, max-age=300");
  expect(response.headers.get("content-type")).toContain("text/html");
  expectSecurity(response);
  const markup = await response.text();
  const escaped = Bun.escapeHTML(name);
  expect(markup).toContain(`<title>${escaped}</title>`);
  expect(markup).not.toContain("<script>");
  expect(markup).not.toContain('content="default"');
  expect(markup).toContain(`<meta property="og:title" content="${escaped}">`);
  expect(markup).toContain(
    '<meta property="og:description" content="Heavy rain, tin roof, thunder 3 km away.">',
  );
  expect(markup).toContain(
    `<meta property="og:url" content="${origin}${url}">`,
  );
});

test("unknown and invalid share ids return a 404 with plain index.html so the SPA can render not-found", async () => {
  for (const id of ["12345678", "00000000"]) {
    const response = await app.request(`/s/${id}`);
    expect(response.status).toBe(404);
    expectSecurity(response);
    expect(await response.text()).toBe(html);
  }
});

test("request logs contain only method, path, status, and duration", async () => {
  await app.request("/api/unknown?key=query-secret", {
    method: "POST",
    headers: {
      "X-HP": "1",
      Authorization: "auth-secret",
      Cookie: "cookie-secret",
    },
    body: "body-secret",
  });
  const record = JSON.parse(String(log.mock.calls[0]?.[0]));
  expect(record).toEqual({
    method: "POST",
    path: "/api/unknown",
    status: 404,
    duration: expect.any(Number),
  });
});
