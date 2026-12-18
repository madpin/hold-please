import { expect, spyOn, test } from "bun:test";
import { llm } from "../state/llm";
import { ApiError, connectEndpoint } from "./api";
import {
  authorization,
  challenge,
  connectionError,
  consume,
  finishCallback,
  randomToken,
} from "./oauth";

const origin = "https://rain.test";
const session = { state: "expected", verifier: "v".repeat(43), path: "/" };
const fetcher = () => spyOn(globalThis, "fetch");

test("fresh PKCE tokens, RFC 7636 S256 vector and provider parameters", async () => {
  const values = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
  expect(randomToken()).toMatch(/^[a-zA-Z0-9_-]{43}$/);
  expect(randomToken()).not.toBe(randomToken());
  expect(await challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
  const url = new URL(
    await authorization(origin, "/s/abc?q=x#rain", sessionStorage),
  );
  const pending = consume(sessionStorage, origin);
  expect(pending.path).toBe("/s/abc?q=x#rain");
  expect(url.origin + url.pathname).toBe("https://openrouter.ai/auth");
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    callback_url: `${origin}/llm/callback`,
    code_challenge: await challenge(pending.verifier),
    code_challenge_method: "S256",
    state: pending.state,
  });
  expect(consume(sessionStorage, origin).verifier).toBe("");
  await authorization(origin, "//away.test", sessionStorage);
  expect(consume(sessionStorage, origin).path).toBe("/");
});
test("rejects denied, mismatched and incomplete callbacks before exchange", async () => {
  using mock = fetcher();
  for (const [query, data, message] of [
    ["error=denied", session, "authorize"],
    ["state=no&code=x", session, "match"],
    ["state=expected&code=x", { ...session, verifier: "" }, "expired"],
    ["state=expected", session, "code"],
  ] as const)
    await expect(
      finishCallback(new URLSearchParams(query), data),
    ).rejects.toThrow(message);
  expect(mock).not.toHaveBeenCalled();
});
test("exchange and custom endpoint send the typed JSON and CSRF header", async () => {
  using mock = fetcher();
  mock
    .mockResolvedValueOnce(Response.json({ connected: true }))
    .mockResolvedValueOnce(Response.json({ connected: true }));
  await finishCallback(new URLSearchParams("state=expected&code=ok"), session);
  const input = { baseUrl: "https://rain.test/v1", model: "m", key: "example" };
  await connectEndpoint(input);
  for (const [i, path, body] of [
    [0, "openrouter/exchange", { code: "ok", verifier: session.verifier }],
    [1, "connect", input],
  ] as const) {
    expect(mock.mock.calls[i]).toMatchObject([
      `/api/llm/${path}`,
      { method: "POST", headers: { "X-HP": "1" }, body: JSON.stringify(body) },
    ]);
  }
});
test("reports provider errors and rate-limit delay", () => {
  for (const [status, code, message] of [
    [400, "blocked_url", "allowed. Server detail"],
    [400, "invalid_request", "base URL"],
    [403, "forbidden", "refused"],
    [413, "body_too_large", "large"],
    [429, "rate_limited", "12 seconds"],
    [502, "upstream_error", "unavailable"],
  ] as const) {
    expect(
      connectionError(new ApiError(code, "Server detail", status, 12)),
    ).toContain(message);
  }
  expect(
    connectionError(new ApiError("exchange_failed", "", 400), true),
  ).toContain("code");
});
test("store refreshes user status, deletes the session and discovers fallback", async () => {
  using mock = fetcher();
  const user = {
    source: "user",
    connected: true,
    provider: "custom",
    host: "rain.test",
    model: "rain",
  } as const;
  const server = { source: "server", connected: false, provider: "openrouter" };
  mock
    .mockResolvedValueOnce(Response.json(user))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json(server));
  const pending = llm.getState().refresh();
  expect(llm.getState().loading).toBe(true);
  await pending;
  expect(llm.getState().status).toEqual(user);
  await llm.getState().disconnect();
  expect(llm.getState()).toMatchObject({
    status: server,
    loading: false,
    error: "",
  });
  expect(mock.mock.calls[1]).toMatchObject([
    "/api/llm/connect",
    { method: "DELETE", headers: { "X-HP": "1" } },
  ]);
  mock.mockResolvedValueOnce(Response.json({}));
  await llm.getState().refresh();
  expect(llm.getState().error).toContain("status");
});
