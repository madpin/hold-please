// NL route contracts, quotas, transport selection and error redaction.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { createApp } from "../app";
import { parseConfig } from "../config";
import { openDatabase } from "../database";
import { createSessionCookies } from "../llm/cookie";
import type { ExchangeFetch } from "../llm/exchange";
import { makeTestTls } from "../llm/test-tls";

const config = parseConfig({
  PUBLIC_URL: "https://site.test/path",
  LLM_MODELS: "first,second",
});
const shared = "shared-sensitive-key",
  personal = "personal-sensitive-key";
let time = Date.UTC(2026, 1, 1);
const now = () => time;
const cookies = createSessionCookies(config.secret, config.publicUrl, now);
function cookie(model = "first", custom?: string, key = personal) {
  return cookies
    .setCookie(
      cookies.sealSession({
        provider: custom ? "custom" : "openrouter",
        baseUrl: custom,
        key,
        model,
        mode: "json_schema",
        iat: Math.floor(now() / 1000),
      }),
    )
    .split(";")[0];
}
function completion(content: unknown = "{}") {
  return Response.json({
    model: "reported",
    usage: { total_tokens: 42, detail: personal },
    choices: [{ message: { content, reasoning: "{}" } }],
  });
}
let upstream: ExchangeFetch,
  app: ReturnType<typeof createApp>,
  db: ReturnType<typeof openDatabase>;
let calls: { url: string; init: RequestInit }[];
function setup(options: Partial<Parameters<typeof createApp>[0]> = {}) {
  app?.stopTimers();
  app = createApp({
    ...config,
    db,
    webRoot: ".",
    now,
    openrouterApiKey: shared,
    fetch: (url, init) => {
      calls.push({ url, init });
      return upstream(url, init);
    },
    ...options,
  });
}
beforeEach(() => {
  time = Date.UTC(2026, 1, 1);
  db = openDatabase(":memory:");
  calls = [];
  upstream = async () => completion();
  setup();
});
afterEach(() => {
  app.stopTimers();
  db.close();
});
function post(
  body: unknown = { prompt: "rain" },
  session = "",
  ip = "127.0.0.1",
) {
  return app.request("/api/nl", {
    method: "POST",
    headers: { "X-HP": "1", Cookie: session, "X-Forwarded-For": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
async function checkError(r: Response, status: number, code: string) {
  expect(r.status).toBe(status);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(await r.json()).toMatchObject({
    error: { code, message: expect.any(String) },
  });
}
test("routes OpenRouter requests with fallback models, attribution and private usage metadata stripped", async () => {
  for (const [session, key, model] of [
    ["", shared, undefined],
    [cookie("outside"), personal, "outside"],
    [cookie(), personal, undefined],
  ] as const) {
    const r = await post(
      { prompt: " rain ", scene: { name: "Base" } },
      session,
    );
    expect(await r.json()).toMatchObject({
      source: session ? "user" : "server",
      model: "reported",
      clamped: [],
      usage: { total_tokens: 42 },
    });
    const call = calls.at(-1);
    expect(call?.url).toBe("https://openrouter.ai/api/v1/chat/completions");
    const headers = new Headers(call?.init.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${key}`);
    expect(headers.get("HTTP-Referer")).toBe("https://site.test");
    expect(headers.get("X-OpenRouter-Title")).toBe("hold-please");
    expect(headers.get("Content-Type")).toBe("application/json");
    const data = JSON.parse(String(call?.init.body));
    expect(data.model).toBe(model);
    expect(data).toMatchObject({
      models: ["first", "second"],
      provider: { require_parameters: true },
      plugins: [{ id: "response-healing" }],
      reasoning: { effort: "low" },
      max_tokens: 4096,
      temperature: 0.7,
      stream: false,
      response_format: {
        type: "json_schema",
        json_schema: { name: "scene", strict: true },
      },
    });
    expect(JSON.parse(data.messages.at(-1).content)).toMatchObject({
      currentScene: { name: "Base" },
      description: "rain",
    });
  }
  expect(db.query("SELECT fallback_calls FROM llm_usage").get()).toEqual({
    fallback_calls: 1,
  });
});
test("downgrades twice, repairs once, and remembers prompt mode in the sealed cookie", async () => {
  const answers = [
    new Response("No endpoints support the requested parameters", {
      status: 404,
    }),
    new Response("", { status: 400 }),
    completion(null),
    completion([
      {
        type: "text",
        text: 'Preamble\n```json\n{"rain":{"intensity":9},"extra":"drop"}\n```',
      },
    ]),
  ];
  upstream = async () => answers.shift() ?? completion();
  const r = await post(undefined, cookie());
  const body = await r.json();
  expect(body).toMatchObject({
    clamped: ["rain.intensity"],
    scene: { rain: { intensity: 1 } },
  });
  expect(body).not.toHaveProperty("scene.extra");
  expect(
    calls.map((c) => JSON.parse(String(c.init.body)).response_format?.type),
  ).toEqual(["json_schema", "json_object", undefined, undefined]);
  const saved = r.headers.getSetCookie()[0];
  expect(cookies.openSession(saved)?.mode).toBe("prompt");
  await post(undefined, saved);
  expect(
    JSON.parse(String(calls[4].init.body)).response_format,
  ).toBeUndefined();
});
test("repairs malformed output and charges attempts to UTC days", async () => {
  setup({ llmFallbackDaily: 2 });
  upstream = async () => (calls.length === 1 ? completion("{") : completion());
  expect((await post()).status).toBe(200);
  const retry = await post();
  expect(retry.headers.get("Retry-After")).toBe("86400");
  await checkError(retry, 429, "fallback_quota_exhausted");
  expect(calls).toHaveLength(2);
  expect((await post(undefined, cookie())).status).toBe(200);
  time += 86400000;
  expect((await post()).status).toBe(200);
});
test("invalid types after repair return 422 and keep bad content out of the conversation", async () => {
  upstream = async () =>
    completion(JSON.stringify({ env: { space: personal } }));
  await checkError(await post(), 422, "llm_invalid");
  expect(calls).toHaveLength(2);
  expect(String(calls[1].init.body)).toContain("Invalid value at env.space");
  expect(String(calls[1].init.body)).not.toContain(personal);
});
test("server fallback caches a successful json_object rung", async () => {
  upstream = async () =>
    calls.length === 1 ? new Response(null, { status: 400 }) : completion();
  expect((await post()).status).toBe(200);
  expect((await post()).status).toBe(200);
  expect(
    calls.map((c) => JSON.parse(String(c.init.body)).response_format.type),
  ).toEqual(["json_schema", "json_object", "json_object"]);
});
test("requires a connection and validates CSRF, shape, prompt and actual bytes", async () => {
  setup({ openrouterApiKey: undefined });
  await checkError(
    await post(undefined, "hp_llm=invalid"),
    401,
    "llm_not_connected",
  );
  for (const bad of [
    "{",
    { prompt: "  " },
    { prompt: "x".repeat(501) },
    { prompt: "x", unknown: 1 },
    { prompt: "x", base: null },
    { prompt: "x", base: {}, scene: {} },
  ])
    await checkError(await post(bad), 400, "invalid_request");
  await checkError(await post("é".repeat(2050)), 413, "body_too_large");
  await checkError(
    await app.request("/api/nl", { method: "POST" }),
    403,
    "forbidden",
  );
  expect(calls).toHaveLength(0);
});
test("enforces overall, fallback IP, and site buckets", async () => {
  const user = cookie();
  for (let i = 0; i < 20; i++)
    expect((await post(undefined, user)).status).toBe(200);
  await checkError(await post(undefined, user), 429, "rate_limited");
  for (let ip = 2; ip <= 4; ip++) {
    for (let i = 0; i < 5; i++)
      expect((await post(undefined, "", `127.0.0.${ip}`)).status).toBe(200);
    const limited = await post(undefined, "", `127.0.0.${ip}`);
    expect(limited.headers.get("retry-after")).toBe("720");
    await checkError(limited, 429, "rate_limited");
  }
  const site = await post(undefined, "", "127.0.0.5");
  expect(site.headers.get("retry-after")).toBe("4");
  await checkError(site, 429, "rate_limited");
});
test.each([
  [401, 401, "llm_key_rejected"],
  [403, 401, "llm_key_rejected"],
  [402, 402, "llm_payment_required"],
  [404, 502, "llm_no_endpoint"],
  [429, 429, "llm_rate_limited"],
  [500, 502, "llm_upstream_error"],
] as const)(
  "maps upstream %i and redacts echoed credentials",
  async (status, expected, code) => {
    const log = spyOn(console, "info").mockImplementation(() => {});
    try {
      upstream = async () =>
        new Response(personal, { status, headers: { "Retry-After": "99999" } });
      const r = await post({ prompt: "private-description" }, cookie());
      expect(await r.clone().text()).not.toContain(personal);
      expect([...r.headers].flat().join(" ")).not.toContain(personal);
      if (status === 429) expect(r.headers.get("Retry-After")).toBe("3600");
      await checkError(r, expected, code);
      expect(JSON.stringify(log.mock.calls)).not.toMatch(
        /personal-sensitive-key|private-description/,
      );
    } finally {
      log.mockRestore();
    }
  },
);
test("aborts timed-out OpenRouter calls", async () => {
  setup({ nlTimeoutMs: 10 });
  upstream = (_url, init) =>
    new Promise((_resolve, reject) =>
      init.signal?.addEventListener("abort", () => reject(new Error(personal))),
    );
  await checkError(await post(), 504, "llm_timeout");
  expect(calls[0].init.signal?.aborted).toBe(true);
});
test("custom cookie uses pinned TLS on each rung and standard fields only", async () => {
  const tls = makeTestTls();
  const bodies: Record<string, unknown>[] = [];
  const server = createServer(tls, async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    bodies.push(JSON.parse(Buffer.concat(chunks).toString()));
    expect(req.url).toBe("/v1/chat/completions");
    expect(req.headers.authorization).toBe(`Bearer ${personal}`);
    if (bodies.length === 3) {
      res.writeHead(500);
      res.end(personal);
      return;
    }
    res.statusCode = bodies.length === 1 ? 400 : 200;
    res.end(await completion().text());
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    let resolutions = 0;
    setup({
      allowPrivateLlmHosts: true,
      endpointCa: tls.cert,
      resolveEndpoint: async () => {
        resolutions++;
        return [{ address: "127.0.0.1", family: 4 }];
      },
    });
    const r = await post(
      undefined,
      cookie(
        "custom-model",
        `https://endpoint.invalid:${(server.address() as AddressInfo).port}/v1`,
      ),
    );
    expect(r.status).toBe(200);
    expect(cookies.openSession(r.headers.getSetCookie()[0])?.mode).toBe(
      "json_object",
    );
    expect(resolutions).toBe(2);
    expect(calls).toHaveLength(0);
    expect(db.query("SELECT * FROM llm_usage").all()).toEqual([]);
    expect(Object.keys(bodies[1]).sort()).toEqual([
      "max_tokens",
      "messages",
      "model",
      "response_format",
      "temperature",
    ]);
    expect(bodies[1].model).toBe("custom-model");
    const logs = (["info", "warn", "error"] as const).map((method) =>
      spyOn(console, method).mockImplementation(() => {}),
    );
    try {
      const session = r.headers.getSetCookie()[0].split(";")[0];
      const failed = await post({ prompt: "private-description" }, session);
      await checkError(failed, 502, "llm_upstream_error");
      expect(bodies).toHaveLength(3);
      const captured = JSON.stringify(logs.map((log) => log.mock.calls));
      for (const value of [
        personal,
        "private-description",
        session,
        "endpoint.invalid",
      ])
        expect(captured).not.toContain(value);
    } finally {
      for (const log of logs) log.mockRestore();
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("stops a capability probe at the daily cap and preserves the reservation across app restarts", async () => {
  setup({ llmFallbackDaily: 1 });
  upstream = async () => new Response(null, { status: 400 });
  await checkError(await post(), 429, "fallback_quota_exhausted");
  setup({ llmFallbackDaily: 1 });
  await checkError(await post(), 429, "fallback_quota_exhausted");
  expect(calls).toHaveLength(1);
});
test("rejects credentials echoed as successful scene or model metadata", async () => {
  for (const payload of [
    { model: personal },
    { choices: [{ message: { content: JSON.stringify({ name: personal }) } }] },
  ]) {
    upstream = async () =>
      Response.json({ choices: [{ message: { content: "{}" } }], ...payload });
    const r = await post(undefined, cookie());
    expect(await r.clone().text()).not.toContain(personal);
    await checkError(r, 502, "llm_upstream_error");
  }
});
test("rejects a long credential echoed as the scene name before truncation", async () => {
  const long = `k-${"x".repeat(88)}`;
  upstream = async () => completion(JSON.stringify({ name: long }));
  const r = await post(undefined, cookie("first", undefined, long));
  expect(await r.clone().text()).not.toContain("xxxxxxxxxx");
  await checkError(r, 502, "llm_upstream_error");
});
test("sends a selected model from the fallback list first", async () => {
  await post(undefined, cookie("second"));
  const data = JSON.parse(String(calls.at(-1)?.init.body));
  expect(data.models).toEqual(["second", "first"]);
  expect(data.model).toBeUndefined();
});
