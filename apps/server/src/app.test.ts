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
let errorLog: ReturnType<typeof spyOn<typeof console, "error">>;

function build(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  return createApp({
    secret: Buffer.alloc(32).toString("base64"),
    llmModels: ["test"],
    webRoot,
    db,
    publicUrl: new URL(origin),
    trustProxyHops: 1,
    now: () => time,
    ...overrides,
  });
}

beforeEach(async () => {
  time = 400 * DAY;
  webRoot = await mkdtemp(join(tmpdir(), "hold-please-static-"));
  await writeFile(join(webRoot, "index.html"), html);
  db = openDatabase(":memory:");
  log = spyOn(console, "info").mockImplementation(() => {});
  errorLog = spyOn(console, "error").mockImplementation(() => {});
  app = build();
});

afterEach(async () => {
  app.stopTimers();
  db.close();
  log.mockRestore();
  errorLog.mockRestore();
  await rm(webRoot, { recursive: true, force: true });
});

function records(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.map(
    (call) => JSON.parse(String(call[0])) as Record<string, unknown>,
  );
}

function chunked(text: string) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 1000)
        controller.enqueue(bytes.subarray(i, i + 1000));
      controller.close();
    },
  });
}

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
  expect(response.headers.get("strict-transport-security")).toBe(
    "max-age=31536000",
  );
  expect(
    [...response.headers.keys()].some((name) =>
      name.startsWith("access-control-"),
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
    listeners: 0,
    opusListeners: 0,
    fire: false,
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
    expectSecurity(response);
    expect(await response.text()).toBe(html);
  }

  const asset = await app.request("/assets/index-ABCdef09.js");
  expect(asset.status).toBe(200);
  expect(asset.headers.get("cache-control")).toBe(
    "public, max-age=31536000, immutable",
  );
  expectSecurity(asset);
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
      new Headers({ "X-HP": "1", Origin: "null" }),
      new Headers({ "X-HP": "1", "Sec-Fetch-Site": "cross-site" }),
      new Headers({ "X-HP": "1", "Sec-Fetch-Site": "same-site" }),
      new Headers({ "X-HP": "1", Origin: origin, "Sec-Fetch-Site": "x" }),
    ]) {
      const response = await app.request("/api/future", { method, headers });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: {
          code: "forbidden",
          message: "Request failed the same-origin check",
        },
      });
      expectSecurity(response);
    }
    for (const headers of [
      new Headers({ "X-HP": "1" }),
      new Headers({ "X-HP": "1", "Sec-Fetch-Site": "same-origin" }),
      new Headers({ "X-HP": "1", "Sec-Fetch-Site": "none" }),
      new Headers({
        "X-HP": "1",
        Origin: origin,
        "Sec-Fetch-Site": "same-origin",
      }),
    ]) {
      expect(
        (await app.request("/api/future", { method, headers })).status,
      ).toBe(404);
    }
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
  expectSecurity(limited);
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
    path: "/api/*",
    status: 404,
    duration: expect.any(Number),
  });
});

test("rate-limit events log a keyed client hash and the source, never the address", async () => {
  const read = () =>
    app.request("/api/scenes/12345678?key=query-secret", undefined, {
      socketAddress: "192.0.2.3",
    });
  for (let i = 0; i < 120; i++) await read();
  expect((await read()).status).toBe(429);
  const cloudflare = {
    "X-HP": "1",
    "X-Forwarded-For": "162.158.1.1",
    "CF-Connecting-IP": "203.0.113.5",
  };
  for (let i = 0; i < 20; i++) await post({ seed: 1 }, cloudflare);
  expect((await post({ seed: 1 }, cloudflare)).status).toBe(429);
  const events = records(log).filter(
    (record) => record.event === "rate_limited",
  );
  expect(events).toEqual([
    {
      event: "rate_limited",
      limiter: "read",
      client: expect.stringMatching(/^[0-9a-f]{8}$/),
      via: "socket",
    },
    {
      event: "rate_limited",
      limiter: "save",
      client: expect.stringMatching(/^[0-9a-f]{8}$/),
      via: "cloudflare",
    },
  ]);
  expect(events[0]?.client).not.toBe(events[1]?.client);
  const logs = JSON.stringify(log.mock.calls);
  for (const secret of ["192.0.2.3", "203.0.113.5", "162.158", "query-secret"])
    expect(logs).not.toContain(secret);
});

test("unexpected errors log only the error class and return a generic 500", async () => {
  db.run("INSERT INTO scenes VALUES ('12345678', 'h', 1, '{}', 'Rain', 0, ?)", [
    time / 1000,
  ]);
  const boom = () => {
    throw new TypeError("secret-detail");
  };
  const upgrade = spyOn(scenePackage, "upgradeScene").mockImplementation(boom);
  try {
    const response = await app.request("/api/scenes/12345678?q=query-secret");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "internal_error", message: "Internal server error" },
    });
    expectSecurity(response);
    expect(records(errorLog)).toEqual([
      {
        event: "error",
        error: "TypeError",
      },
    ]);
    const logs = JSON.stringify(errorLog.mock.calls);
    expect(logs).not.toContain("secret-detail");
    expect(logs).not.toContain("query-secret");
  } finally {
    upgrade.mockRestore();
  }
});

test("sends HSTS only when PUBLIC_URL is https", async () => {
  const plain = build({ publicUrl: new URL("http://localhost:3000") });
  try {
    for (const path of ["/healthz", "/", "/api/unknown"]) {
      expect(
        (await app.request(path)).headers.get("strict-transport-security"),
      ).toBe("max-age=31536000");
      expect(
        (await plain.request(path)).headers.get("strict-transport-security"),
      ).toBeNull();
    }
  } finally {
    plain.stopTimers();
  }
});

test("caps chunked bodies without Content-Length with 413 on every JSON route", async () => {
  const send = (path: string, text: string) =>
    app.request(path, {
      method: "POST",
      headers: { "X-HP": "1" },
      body: chunked(text),
      duplex: "half",
    } as RequestInit);
  const probe = new Request(origin, {
    method: "POST",
    body: chunked("{}"),
    duplex: "half",
  } as RequestInit);
  expect(probe.headers.has("content-length")).toBe(false);
  for (const [path, size] of [
    ["/api/scenes", 16 * 1024],
    ["/api/llm/openrouter/exchange", 1024],
    ["/api/llm/connect", 4096],
  ] as const) {
    const body = JSON.stringify({ pad: "x".repeat(size) });
    const response = await send(path, body);
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      error: { code: "body_too_large" },
    });
    expectSecurity(response);
  }
  const scene = JSON.stringify({ scene: { seed: 3 } });
  expect((await send("/api/scenes", scene)).status).toBe(201);
  expect((await send("/api/scenes", "{not json")).status).toBe(400);
});

test("static serving never escapes the web root or serves dotfiles", async () => {
  const base = await mkdtemp(join(tmpdir(), "hold-please-traversal-"));
  const root = join(base, "web");
  await mkdir(join(root, "assets"), { recursive: true });
  await Promise.all([
    writeFile(join(base, "secret.txt"), "TOP-SECRET"),
    writeFile(join(root, "index.html"), html),
    writeFile(join(root, ".env"), "DOT-SECRET"),
    writeFile(join(root, "assets", ".hidden"), "DOT-SECRET"),
  ]);
  const isolated = build({ webRoot: root });
  try {
    for (const path of [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/%2e%2e%2fsecret.txt",
      "/..%2fsecret.txt",
      "/..%5csecret.txt",
      "/%5c..%5csecret.txt",
      "/assets/..%2f..%2fsecret.txt",
      "/assets/%2e%2e/%2e%2e/secret.txt",
      "/..%252fsecret.txt",
      "/%252e%252e/secret.txt",
      "/x/..%00/secret.txt",
    ]) {
      const response = await isolated.request(path);
      const text = await response.text();
      expect(text).not.toContain("TOP-SECRET");
      if (response.status === 200) expect(text).toBe(html);
      else expect(response.status).toBe(404);
    }
    for (const path of [
      "/.env",
      "/%2eenv",
      "/%252eenv",
      "/assets/.hidden",
      "/assets/%2ehidden",
    ]) {
      const response = await isolated.request(path);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("DOT-SECRET");
    }
    expect(await (await isolated.request("/index.html")).text()).toBe(html);
  } finally {
    isolated.stopTimers();
    await rm(base, { recursive: true, force: true });
  }
});

test("rejects unavailable formats, invalid options and missing saved scenes", async () => {
  for (const [path, status, code] of [
    ["12345678?f=ogg", 400, "bad_format"],
    ["12345678?f=opus", 404, "not_found"],
    ["12345678?t=-1", 400, "bad_request"],
    ["12345678?t=Infinity", 400, "bad_request"],
    ["12345678?t=1e200", 400, "bad_request"],
    ["12345678?seed=4294967296", 400, "bad_request"],
    ["12345678?sleepMin=4", 400, "bad_request"],
    ["12345678?sleepMin=481", 400, "bad_request"],
    ["bad.mp3", 404, "not_found"],
    ["12345678", 404, "not_found"],
  ] as const) {
    const result = await app.request(`/stream/${path}`);
    expectSecurity(result);
    expect(result.status).toBe(status);
    expect(await result.json()).toMatchObject({ error: { code } });
  }
  const limited = await app.request("/stream/12345678");
  expectSecurity(limited);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("6");
});

test("serves shared MP3 responses, reports listener counts and enforces the render cap", async () => {
  const { id } = (await (
    await post({ seed: 9, name: "Räin\r\nCity" })
  ).json()) as { id: string };
  const path = `/stream/${id}`;
  const health = async () => (await app.request("/healthz")).json();
  const head = await app.request(path, { method: "HEAD" });
  expect(head.status).toBe(200);
  expect(await health()).toMatchObject({ renders: 0, listeners: 0 });

  const abort = new AbortController();
  const first = await app.request(`${path}?t=30.25&sleepMin=5`, {
    signal: abort.signal,
  });
  const alias = await app.request(`${path}.mp3?f=opus&t=1800&seed=9`);
  for (const stream of [first, alias]) {
    expect(stream.status).toBe(200);
    expect(stream.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(stream.headers.get("Cache-Control")).toBe("no-store");
    expect(stream.headers.get("X-Accel-Buffering")).toBe("no");
    expect(stream.headers.get("icy-name")).toBe("hold-please R inCity");
    expect(stream.headers.has("Content-Length")).toBe(false);
    expectSecurity(stream);
  }
  expect(await health()).toMatchObject({ renders: 1, listeners: 2 });
  const other = await app.request(`${path}?f=mp3&seed=10`);
  expect(other.status).toBe(200);
  const full = await app.request(`${path}?seed=11`);
  expectSecurity(full);
  expect(full.status).toBe(503);
  expect(full.headers.get("Retry-After")).toBe("30");
  expect(await full.json()).toMatchObject({ error: { code: "at_capacity" } });
  abort.abort();
  await alias.body?.cancel();
  await other.body?.cancel();
  expect(await health()).toMatchObject({ renders: 2, listeners: 0 });
});

test("serves Ogg Opus and honors the disabled tier setting", async () => {
  const { id } = (await (await post({ seed: 9 })).json()) as { id: string };
  const path = `/stream/${id}?f=opus`;
  const stream = await app.request(path);
  expect(stream.status).toBe(200);
  expect(stream.headers.get("Content-Type")).toBe("audio/ogg; codecs=opus");
  expect(stream.headers.get("Cache-Control")).toBe("no-store");
  expect(stream.headers.get("X-Accel-Buffering")).toBe("no");
  expect(stream.headers.has("icy-name")).toBe(false);
  const reader = stream.body?.getReader();
  let head = Buffer.alloc(0);
  while (head.length < 36) {
    const chunk = await reader?.read();
    if (!chunk || chunk.done) break;
    head = Buffer.concat([head, chunk.value]);
  }
  expect(head.toString("ascii", 28, 36)).toBe("OpusHead");
  expect(await (await app.request("/healthz")).json()).toMatchObject({
    renders: 1,
    listeners: 1,
    opusListeners: 1,
  });
  await reader?.cancel();

  const disabled = build({ streamOpus: false });
  try {
    const response = await disabled.request(path);
    expect(response.status).toBe(406);
    expect(await response.json()).toMatchObject({
      error: { code: "format_unavailable" },
    });
  } finally {
    disabled.stopTimers();
  }
});

test("HTML errors use fixed copy and preserve machine routes and SPA routing", async () => {
  const headers = { Accept: "text/html", Origin: "https://foreign.example" };
  async function page(path: string, status: number) {
    const res = await app.request(path, { headers });
    expect(res.status).toBe(status);
    expectSecurity(res);
    expect(res.headers.get("content-type")).toContain("text/html");
    const body = await res.text();
    expect(body).toContain(`<h1>${status}</h1>`);
    expect(body).not.toMatch(/<script|src=|secret-detail|private\.db/);
  }
  await page("/.env", 404);
  await page("/assets/missing.js", 404);
  for (const path of ["/alexa/unknown", "/stream", "/api/missing"]) {
    const r = await app.request(path, { headers });
    expectSecurity(r);
    expect(await r.json()).toMatchObject({ error: { code: "not_found" } });
  }
  const method = await app.request("/stream/id", {
    headers,
    method: "OPTIONS",
  });
  expect(method.status).toBe(405);
  expectSecurity(method);
  const { id } = (await (await post({ seed: 1 })).json()) as { id: string };
  const fail = spyOn(scenePackage, "upgradeScene").mockImplementation(() => {
    throw new Error("secret-detail /tmp/private.db");
  });
  try {
    await page(`/s/${id}`, 500);
    const stream = await app.request(`/stream/${id}`, { headers });
    expect(stream.status).toBe(500);
    expectSecurity(stream);
    expect(await stream.json()).toEqual({
      error: { code: "internal_error", message: "Internal server error" },
    });
    expect(
      JSON.stringify([...errorLog.mock.calls, ...log.mock.calls]),
    ).not.toMatch(/secret-detail|private\.db/);
  } finally {
    fail.mockRestore();
  }
  for (let i = 1; i < 120; i++) await app.request("/api/scenes/missing");
  await page("/s/missing", 429);
  await rm(join(webRoot, "index.html"));
  await page("/client/route", 503);
});

test("access, upstream failure and stream lifecycle logs omit request material", async () => {
  const key = "sk-or-private-test",
    custom = "private-endpoint-key",
    prompt = "private-rain-prompt";
  const socketAddress = "192.0.2.34";
  const headers = {
    "X-HP": "1",
    Cookie: "cookie-private",
    Authorization: "Bearer private-auth",
    "X-Forwarded-For": "162.158.1.1",
    "CF-Connecting-IP": "203.0.113.56",
  };
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  let exchanges = 0,
    completions = 0,
    resolutions = 0;
  app.stopTimers();
  app = build({
    alexaEnabled: true,
    alexaSkillId: "amzn1.ask.skill.test",
    openrouterApiKey: key,
    fetch: async (url, init) => {
      if (url.endsWith("/auth/keys")) exchanges++;
      else {
        expect(new Headers(init.headers).get("authorization")).toBe(
          `Bearer ${key}`,
        );
        completions++;
      }
      throw new Error(key);
    },
    resolveEndpoint: async () => {
      if (++resolutions > 1) throw new Error(custom);
      return [{ address: "8.8.8.8", family: 4 }];
    },
  });
  const send = (path: string, body: unknown, cookie = headers.Cookie) =>
    app.request(
      path,
      {
        method: "POST",
        headers: { ...headers, Cookie: cookie },
        body: JSON.stringify(body),
      },
      { socketAddress },
    );
  try {
    const { id } = (await (
      await send("/api/scenes", { scene: { name: prompt } })
    ).json()) as { id: string };
    const stream = await app.request(
      `/stream/${id}.mp3?sig=private-signature`,
      { headers },
      { socketAddress },
    );
    expect(stream.status).toBe(200);
    await stream.body?.cancel();
    for (let i = 0; i < 10; i++)
      await app.request(
        "/stream/private-id.mp3",
        { headers },
        { socketAddress },
      );
    expect(records(log).some((r) => r.event === "rate_limited")).toBe(true);
    await send("/api/director/timeline", {});
    await send("/alexa", {});
    expect((await send("/api/nl", { prompt })).status).toBe(502);
    expect(
      (
        await send("/api/llm/openrouter/exchange", {
          code: "private-code",
          verifier: "private-verifier".repeat(4),
        })
      ).status,
    ).toBe(502);
    const connected = await send("/api/llm/connect", {
      baseUrl: "https://private-host.test/v1",
      key: custom,
      model: "test",
    });
    expect(connected.status).toBe(200);
    const cookie = connected.headers.getSetCookie()[0].split(";")[0];
    expect(
      (await send("/api/nl", { prompt }, cookie)).status,
    ).toBeGreaterThanOrEqual(400);
    expect([exchanges, completions, resolutions]).toEqual([1, 1, 2]);
    db.run("DROP TABLE scenes");
    expect((await send("/api/scenes", { scene: { seed: 3 } })).status).toBe(
      500,
    );
    app.stopTimers();
    const logs = JSON.stringify([
      ...log.mock.calls,
      ...warn.mock.calls,
      ...errorLog.mock.calls,
    ]);
    expect(logs).toContain("stream_stop");
    for (const sensitive of [
      key,
      custom,
      prompt,
      socketAddress,
      headers.Cookie,
      headers.Authorization,
      headers["X-Forwarded-For"],
      headers["CF-Connecting-IP"],
      "private-code",
      "private-verifier",
      "private-host",
      "private-signature",
      "private-id",
      cookie,
      "Authorization",
      "Set-Cookie",
    ])
      expect(logs).not.toContain(sensitive);
  } finally {
    warn.mockRestore();
  }
});

test("Bun fallback emits a protected generic error even for a renamed exception", async () => {
  const { serverError } = await import("./security");
  const cause = new Error("private-path");
  cause.name = "privateOverride";
  const res = serverError(new URL(origin), cause);
  expectSecurity(res);
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({
    error: { code: "internal_error", message: "Internal server error" },
  });
  expect(records(errorLog)).toEqual([{ event: "error", error: "Error" }]);
});
