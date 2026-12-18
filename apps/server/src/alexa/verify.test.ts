// Signed request integration tests.
import { afterEach, expect, test } from "bun:test";
import { createApp } from "../app";
import { configWarnings, parseConfig } from "../config";
import { openDatabase } from "../database";
import { testAuthority, testHierarchy } from "./test-cert";

const now = Date.now(),
  skill = "amzn1.ask.skill.test",
  ca = testAuthority(now);
const timestamp = new Date(now).toISOString(),
  application = { applicationId: skill };
const data = {
  context: { System: { application } },
  session: { application },
  request: { type: "LaunchRequest", timestamp },
};
const body = JSON.stringify(data),
  url = "https://s3.amazonaws.com/echo.api/test.pem";
let clock = now,
  app: ReturnType<typeof createApp>,
  db: ReturnType<typeof openDatabase>;
function fixture(
  enabled = true,
  cert = () => new Response(ca.leaf()),
  roots = [ca.root],
  options: Partial<Parameters<typeof createApp>[0]> = {},
) {
  let calls = 0;
  db = openDatabase(":memory:");
  app = createApp({
    db,
    webRoot: ".",
    llmModels: ["test"],
    publicUrl: new URL("https://example.org"),
    trustProxyHops: 0,
    secret: Buffer.alloc(32).toString("base64"),
    alexaEnabled: enabled,
    alexaSkillId: skill,
    ...options,
    alexaVerification: {
      now: () => clock,
      roots,
      fetch: async (_, init) => {
        expect(init.redirect).toBe("error");
        calls++;
        return cert();
      },
    },
  });
  const send = (
    raw = body,
    headers: Record<string, string> = {
      "Signature-256": ca.sign(raw),
      SignatureCertChainUrl: url,
    },
  ) => app.request("/alexa", { method: "POST", body: raw, headers });
  return { send, calls: () => calls };
}
afterEach(() => {
  clock = now;
  app?.stopTimers();
  db?.close();
});
test("disabled endpoint", async () => {
  expect((await fixture(false).send()).status).toBe(404);
});
test("modern and legacy signatures use one cached chain", async () => {
  const { send, calls } = fixture();
  const r = await send();
  expect(r.status).toBe(200);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(await r.json()).toMatchObject({
    response: { directives: [{ type: "AudioPlayer.Play" }] },
  });
  expect(
    (
      await send(body, {
        SignatureCertChainUrl: url,
        Signature: ca.sign(body, "sha1"),
      })
    ).status,
  ).toBe(200);
  expect(calls()).toBe(1);
});
test("bad signatures and malformed envelopes have fixed error responses", async () => {
  const { send } = fixture();
  for (const [raw, headers, status] of [
    [body, {}, 400],
    [
      `${body} `,
      { "Signature-256": ca.sign(body), SignatureCertChainUrl: url },
      403,
    ],
    [
      body,
      {
        "Signature-256": "AA==",
        Signature: ca.sign(body, "sha1"),
        SignatureCertChainUrl: url,
      },
      403,
    ],
  ] as [string, Record<string, string>, number][]) {
    const r = await send(raw, headers);
    expect(r.status).toBe(status);
    expect(await r.json()).toMatchObject({
      error: { message: "Alexa request rejected" },
    });
  }
  for (const raw of [
    "{",
    "null",
    JSON.stringify({
      ...data,
      request: { ...data.request, timestamp: "yesterday" },
    }),
    ...[-151000, 151000].map((d) =>
      JSON.stringify({
        ...data,
        request: {
          ...data.request,
          timestamp: new Date(now + d).toISOString(),
        },
      }),
    ),
  ])
    expect((await send(raw)).status).toBe(400);
  for (const override of [
    { context: {} },
    { session: {} },
    { session: { application: { applicationId: "another" } } },
  ])
    expect((await send(JSON.stringify({ ...data, ...override }))).status).toBe(
      403,
    );
  expect((await send(" ".repeat(16385))).status).toBe(413);
});
test("rejects unsafe certificate URLs before fetching", async () => {
  const { send, calls } = fixture();
  for (const u of [
    url.replace("https", "http"),
    url.replace("s3.", "other."),
    url.replace("/echo.api/", "/other/"),
    url.replace(".com", ".com:444"),
    url.replace("/test", "/../test"),
    url.replace("s3.", "user@s3."),
    url.replace("/test", "/%2e%2e/test"),
    url.replace("/test", "/a\\test"),
  ]) {
    expect(
      (
        await send(body, {
          "Signature-256": ca.sign(body),
          SignatureCertChainUrl: u,
        })
      ).status,
    ).toBe(403);
  }
  expect(calls()).toBe(0);
});
test.each([
  "expired",
  "future",
  "SAN",
  "untrusted",
  "download",
  "redirect",
  "oversize",
])("rejects certificate %s", async (kind) => {
  const cert = () => {
    switch (kind) {
      case "expired":
        return new Response(ca.leaf(now - 20000, now - 10000));
      case "future":
        return new Response(ca.leaf(now + 10000, now + 20000));
      case "SAN":
        return new Response(ca.leaf(now - 10000, now + 10000, false));
      case "download":
        throw new Error();
      case "redirect":
        return Response.redirect(url);
      case "oversize":
        return new Response(" ".repeat(65537));
      default:
        return new Response(ca.leaf());
    }
  };
  expect(
    (await fixture(true, cert, kind === "untrusted" ? [] : [ca.root]).send())
      .status,
  ).toBe(403);
});
test("Alexa startup configuration", () => {
  const env = { ALEXA_ENABLED: "1", ALEXA_SKILL_ID: skill };
  expect(() => parseConfig({ ALEXA_ENABLED: "true" })).toThrow("ALEXA_ENABLED");
  for (const id of [undefined, "other"])
    expect(() => parseConfig({ ...env, ALEXA_SKILL_ID: id })).toThrow(
      "ALEXA_SKILL_ID",
    );
  expect(configWarnings(parseConfig(env)).join(" ")).toContain("HTTPS");
  expect(() =>
    parseConfig({
      ...env,
      NODE_ENV: "production",
      PUBLIC_URL: "http://example.org",
      SECRET: Buffer.alloc(32).toString("base64"),
    }),
  ).toThrow("HTTPS");
  expect(
    parseConfig({ ...env, PUBLIC_URL: "https://example.org" }).alexaEnabled,
  ).toBe(true);
});

test("spoken and web descriptions share an upstream daily reservation", async () => {
  let upstream = 0;
  const { send } = fixture(true, undefined, undefined, {
    openrouterApiKey: "test-key",
    llmFallbackDaily: 1,
    fetch: async (_, init) => {
      upstream++;
      expect(init.signal).toBeInstanceOf(AbortSignal);
      return Response.json({ choices: [{ message: { content: "{}" } }] });
    },
  });
  const described = JSON.stringify({
    ...data,
    request: {
      timestamp,
      type: "IntentRequest",
      intent: {
        name: "DescribeSceneIntent",
        slots: { query: { value: "gentle rain" } },
      },
    },
  });
  const first = await send(described);
  expect(await first.json()).toMatchObject({
    response: { directives: [{ type: "AudioPlayer.Play" }] },
  });
  const second = await app.request("/api/nl", {
    method: "POST",
    headers: { "X-HP": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "rain" }),
  });
  expect(second.status).toBe(429);
  expect(await second.json()).toMatchObject({
    error: { code: "fallback_quota_exhausted" },
  });
  expect(await (await send(described)).json()).toMatchObject({
    response: { shouldEndSession: false, reprompt: expect.anything() },
  });
  expect(upstream).toBe(1);
});
test.each([
  ["leaf, intermediate", 200],
  ["leaf, cross-signed root", 200],
  ["leaf, intermediate, cross-signed root", 200],
  ["leaf, intermediate from an unknown authority", 403],
  ["leaf and unrelated cross-signed root only", 403],
])("certificate chain: %s", async (kind, status) => {
  const h = testHierarchy(now);
  const chain: Record<string, string[]> = {
    "leaf, intermediate": [h.leaf(), h.intermediate],
    "leaf, cross-signed root": [h.leaf("Test Root"), h.crossSigned],
    "leaf, intermediate, cross-signed root": [
      h.leaf(),
      h.intermediate,
      h.crossSigned,
    ],
    "leaf, intermediate from an unknown authority": [
      h.leaf(),
      h.unknownIntermediate,
    ],
    "leaf and unrelated cross-signed root only": [h.leaf(), h.crossSigned],
  };
  const { send } = fixture(true, () => new Response(chain[kind].join("\n")), [
    h.root,
  ]);
  const r = await send(body, {
    "Signature-256": h.sign(body),
    SignatureCertChainUrl: url,
  });
  expect(r.status).toBe(status);
});
test("failed certificate downloads are cached briefly", async () => {
  const { send, calls } = fixture(
    true,
    () => new Response("nope", { status: 404 }),
    [ca.root],
    {},
  );
  expect((await send()).status).toBe(403);
  expect((await send()).status).toBe(403);
  expect((await send()).status).toBe(403);
  expect(calls()).toBe(1);
  const other = `${url}x`;
  const headers = {
    "Signature-256": ca.sign(body),
    SignatureCertChainUrl: other,
  };
  expect((await send(body, headers)).status).toBe(403);
  expect(calls()).toBe(2);
  clock = now + 61000;
  const late = JSON.stringify({
    ...data,
    request: { ...data.request, timestamp: new Date(clock).toISOString() },
  });
  expect((await send(late)).status).toBe(403);
  expect(calls()).toBe(3);
});
