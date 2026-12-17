// Tests for the LLM exchange, status, and logout routes.

import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { createApp } from "../app";
import { parseConfig } from "../config";
import { openDatabase } from "../database";
import { createSessionCookies } from "./cookie";
import type { ExchangeFetch } from "./exchange";

const exchangePath = "/api/llm/openrouter/exchange";
const statusPath = "/api/llm/status";
const code = "recognizable-code";
const verifier = "recognizable-verifier-".repeat(3);
const key = "recognizable-private-key";
const config = parseConfig({
  PUBLIC_URL: "https://site.test",
  LLM_MODELS: "first,second",
});
let db: ReturnType<typeof openDatabase>;
let app: ReturnType<typeof createApp>;
let upstream: ExchangeFetch;
function setup(fallback?: string) {
  app = createApp({
    ...config,
    openrouterApiKey: fallback,
    db,
    webRoot: ".",
    now: () => 1700000000000,
    fetch: (url, init) => upstream(url, init),
    resolveEndpoint: async (hostname) =>
      hostname === "blocked.test"
        ? [{ address: "127.0.0.1", family: 4 }]
        : [{ address: "8.8.8.8", family: 4 }],
    exchangeTimeoutMs: 50,
  });
}
beforeEach(() => {
  db = openDatabase(":memory:");
  upstream = async () => Response.json({ key });
  setup();
});
afterEach(() => {
  app.stopTimers();
  db.close();
});
function exchange(
  body: unknown = { code, verifier },
  headers: Record<string, string> = { "X-HP": "1" },
) {
  return app.request(exchangePath, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}
test("posts the exact PKCE contract and returns a user session", async () => {
  const send = mock(upstream);
  upstream = send;
  const response = await exchange();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ connected: true });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(send).toHaveBeenCalledTimes(1);
  const [url, init] = send.mock.calls[0];
  expect(url).toBe("https://openrouter.ai/api/v1/auth/keys");
  expect(init.method).toBe("POST");
  expect(init.redirect).toBe("error");
  expect(new Headers(init.headers).get("Content-Type")).toBe(
    "application/json",
  );
  expect(JSON.parse(String(init.body))).toEqual({
    code,
    code_verifier: verifier,
    code_challenge_method: "S256",
  });
  const cookie = response.headers.getSetCookie()[0].split(";")[0];
  const status = await app.request(statusPath, { headers: { cookie } });
  expect(await status.json()).toEqual({
    connected: true,
    source: "user",
    provider: "openrouter",
    model: "first",
  });
  expect(status.headers.get("cache-control")).toBe("no-store");
  for (const headers of [
    new Headers({ "X-HP": "1", cookie }),
    new Headers({ "X-HP": "1" }),
  ]) {
    const logout = await app.request("/api/llm/connect", {
      method: "DELETE",
      headers,
    });
    expect(logout.status).toBe(204);
    expect(await logout.text()).toBe("");
    expect(logout.headers.getSetCookie()).toEqual([
      "hp_llm=; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=0",
    ]);
  }
});

test("status treats invalid cookies as absent and prefers user credentials", async () => {
  const headers = { Cookie: "hp_llm=invalid" };
  expect(await (await app.request(statusPath, { headers })).json()).toEqual({
    connected: false,
    source: "none",
    provider: null,
  });
  app.stopTimers();
  setup("recognizable-fallback-key");
  expect(await (await app.request(statusPath, { headers })).json()).toEqual({
    connected: false,
    source: "server",
    provider: "openrouter",
    model: "first",
  });
  const cookie = (await exchange()).headers.getSetCookie()[0].split(";")[0];
  expect(
    await (await app.request(statusPath, { headers: { cookie } })).json(),
  ).toMatchObject({ source: "user" });
});

test("status includes the hostname of a custom session", async () => {
  const jar = createSessionCookies(config.secret, config.publicUrl);
  const value = jar.sealSession({
    provider: "custom",
    model: "private-model",
    baseUrl: "https://private.example",
    key,
    iat: 1700000000,
  });
  const response = await app.request(statusPath, {
    headers: { Cookie: `hp_llm=${value}` },
  });
  expect(await response.json()).toEqual({
    connected: true,
    source: "user",
    provider: "custom",
    model: "private-model",
    host: "private.example",
  });
});

test.each([
  [
    "rejected",
    () => new Response("private", { status: 401 }),
    400,
    "exchange_failed",
  ],
  [
    "upstream rate limit",
    () => new Response("private", { status: 429 }),
    502,
    "upstream_error",
  ],
  [
    "upstream timeout",
    () => new Response("private", { status: 408 }),
    502,
    "upstream_error",
  ],
  [
    "server error",
    () => new Response("private", { status: 503 }),
    502,
    "upstream_error",
  ],
  [
    "redirect",
    () => Response.redirect("https://elsewhere.test"),
    502,
    "upstream_error",
  ],
  ["bad json", () => new Response("{"), 502, "upstream_error"],
  ["missing key", () => Response.json({}), 502, "upstream_error"],
  [
    "invalid key",
    () => Response.json({ key: "x\r\ny" }),
    502,
    "upstream_error",
  ],
  [
    "oversized stream",
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(JSON.stringify({ key })),
            );
            controller.enqueue(new Uint8Array(16384).fill(32));
            controller.close();
          },
        }),
      ),
    502,
    "upstream_error",
  ],
  [
    "network",
    () => {
      throw new Error(key);
    },
    502,
    "upstream_error",
  ],
] as const)(
  "maps %s to a generic JSON failure",
  async (_name, reply, status, code) => {
    upstream = async () => reply();
    const response = await exchange();
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
      error: { code, message: expect.any(String) },
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
  },
);

test("aborts a pending fetch on timeout", async () => {
  upstream = (_url, { signal }) =>
    new Promise((_resolve, reject) =>
      signal?.addEventListener("abort", () => reject(new Error(key))),
    );
  const res = await exchange();
  expect(res.status).toBe(502);
  expect(await res.json()).toMatchObject({ error: { code: "upstream_error" } });
});

test("rejects malformed, oversized and cross-origin requests before fetching", async () => {
  const send = mock(upstream);
  upstream = send;
  for (const body of [
    { code: "", verifier },
    { code: "x".repeat(513), verifier },
    { code: "unsafe?", verifier },
    { code, verifier: "x".repeat(42) },
    { code, verifier: "x".repeat(129) },
    { code, verifier: `${verifier}!` },
  ]) {
    expect((await exchange(body)).status).toBe(400);
  }
  expect((await exchange({ code: "x".repeat(1024), verifier })).status).toBe(
    413,
  );
  for (const headers of [
    new Headers(),
    new Headers({ "X-HP": "1", Origin: "https://foreign.test" }),
  ]) {
    for (const [path, method] of [
      [exchangePath, "POST"],
      ["/api/llm/connect", "DELETE"],
    ]) {
      expect((await app.request(path, { method, headers })).status).toBe(403);
    }
  }
  expect(send).not.toHaveBeenCalled();
});

test("limits the exchange to ten requests per hour per IP", async () => {
  const headers = { "X-HP": "1", "X-Forwarded-For": "192.0.2.1" };
  for (let i = 0; i < 10; i++)
    expect((await exchange({ code, verifier }, headers)).status).toBe(200);
  const limited = await exchange({ code, verifier }, headers);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBe("360");
  expect(
    (
      await exchange(
        { code, verifier },
        { ...headers, "X-Forwarded-For": "192.0.2.2" },
      )
    ).status,
  ).toBe(200);
});

test("exchange and status keep secrets out of response bodies and logs", async () => {
  const spies = (
    ["log", "info", "warn", "error", "debug", "trace", "dir", "table"] as const
  ).map((method) => spyOn(console, method).mockImplementation(() => {}));
  try {
    const success = await exchange();
    const cookie = success.headers.getSetCookie()[0].split(";")[0];
    const status = await app.request(statusPath, { headers: { cookie } });
    const responses = [success, status];
    for (const status of [400, 500]) {
      upstream = async () =>
        new Response(JSON.stringify({ key, code, verifier, cookie }), {
          status,
        });
      responses.push(await exchange());
    }
    const bodies = await Promise.all(responses.map((res) => res.text()));
    const logs = JSON.stringify(spies.map((spy) => spy.mock.calls));
    expect(logs).toContain(exchangePath);
    for (const output of [...bodies, logs]) {
      for (const secret of [key, code, verifier, cookie.slice(7)])
        expect(output).not.toContain(secret);
    }
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
});

const custom = {
  baseUrl: "https://MODEL.test:8443/private/v1/#drop",
  model: "model",
  key,
};
function connect(
  body: unknown = custom,
  headers: Record<string, string> = { "X-HP": "1" },
) {
  return app.request("/api/llm/connect", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}
test("custom connect seals the normalized session and redacts keys and paths", async () => {
  const log = spyOn(console, "info").mockImplementation(() => {});
  try {
    const res = await connect();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ connected: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
    const header = res.headers.getSetCookie()[0];
    expect(header).toEndWith(
      "; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=2592000",
    );
    const cookie = header.split(";")[0];
    expect(
      createSessionCookies(
        config.secret,
        config.publicUrl,
        () => 1700000000000,
      ).openSession(cookie),
    ).toEqual({
      ...custom,
      baseUrl: "https://model.test:8443/private/v1",
      provider: "custom",
      mode: "json_schema",
      iat: 1700000000,
    });
    const status = await app.request(statusPath, { headers: { cookie } });
    expect(await status.json()).toEqual({
      connected: true,
      source: "user",
      provider: "custom",
      model: "model",
      host: "model.test",
    });
    const failed = await connect({
      ...custom,
      baseUrl: `https://${key}@model.test`,
    });
    expect(await failed.json()).toEqual({
      error: {
        code: "blocked_url",
        message: "Endpoint URL is unavailable or blocked",
      },
    });
    const logout = await app.request("/api/llm/connect", {
      method: "DELETE",
      headers: { cookie, "X-HP": "1" },
    });
    expect(logout.headers.getSetCookie()[0]).toContain("Max-Age=0");
    const logs = JSON.stringify(log.mock.calls);
    for (const secret of [key, "/private/v1", cookie])
      expect(logs).not.toContain(secret);
  } finally {
    log.mockRestore();
  }
});
test.each([
  [{ ...custom, baseUrl: "https://blocked.test" }, 400, "blocked_url"],
  [{ ...custom, baseUrl: "https://[::1]" }, 400, "blocked_url"],
  [{ ...custom, baseUrl: 1 }, 400, "invalid_request"],
  [{ ...custom, key: "x\r\ny" }, 400, "invalid_request"],
  [{ ...custom, key: "x".repeat(513) }, 400, "invalid_request"],
  [{ ...custom, model: "" }, 400, "invalid_request"],
  [{ ...custom, model: "x".repeat(201) }, 400, "invalid_request"],
  [{ ...custom, key: "x".repeat(4096) }, 413, "body_too_large"],
] as const)("validates connect input %#", async (body, status, code) => {
  const res = await connect(body);
  expect(res.status).toBe(status);
  expect(await res.json()).toMatchObject({ error: { code } });
  expect(res.headers.getSetCookie()).toEqual([]);
});
test("custom connect enforces CSRF, origin and per-IP limits", async () => {
  expect((await connect(custom, {})).status).toBe(403);
  expect(
    (await connect(custom, { "X-HP": "1", Origin: "https://foreign.test" }))
      .status,
  ).toBe(403);
  for (let i = 0; i < 10; i++) expect((await connect()).status).toBe(200);
  const limited = await connect();
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBe("360");
  expect(
    (await connect(custom, { "X-HP": "1", "X-Forwarded-For": "1.1.1.1" }))
      .status,
  ).toBe(200);
});

test("connect keeps blocked addresses out of errors, makes no HTTP call, and caps cookie size", async () => {
  const send = mock(upstream);
  upstream = send;
  const blocked = await connect({ ...custom, baseUrl: "https://blocked.test" });
  const text = await blocked.text();
  expect(blocked.status).toBe(400);
  for (const leak of ["127.0.0.1", "blocked.test", "8.8.8.8"])
    expect(text).not.toContain(leak);
  const long = await connect({
    baseUrl: `https://model.test/${"a".repeat(2000)}`,
    model: "\u20ac".repeat(200),
    key: "k".repeat(512),
  });
  const cookies = long.headers.getSetCookie();
  if (long.status === 200) expect(cookies[0].length).toBeLessThanOrEqual(4096);
  else {
    expect(long.status).toBe(400);
    expect(cookies).toEqual([]);
  }
  const chunks = [
    new TextEncoder().encode(
      JSON.stringify({ ...custom, key: "x".repeat(5000) }),
    ),
  ];
  const streamed = await app.request("/api/llm/connect", {
    method: "POST",
    headers: { "X-HP": "1" },
    body: new ReadableStream({
      start(c) {
        c.enqueue(chunks[0]);
        c.close();
      },
    }),
    duplex: "half",
  } as RequestInit);
  expect(streamed.status).toBe(413);
  expect(send).not.toHaveBeenCalled();
});
