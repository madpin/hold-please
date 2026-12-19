import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createDefaultScene, MixSchema } from "@hold-please/scene";
import { ApiError, getScene, nl, saveScene } from "./api";

const scene = createDefaultScene(42);
let fetcher: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;

beforeEach(() => {
  fetcher = spyOn(globalThis, "fetch");
});
afterEach(() => fetcher.mockRestore());

test("saves JSON with same-origin mode and mutation headers", async () => {
  const saved = {
    id: "Abcdef12",
    url: "/s/Abcdef12",
    shareUrl: "https://example.test/s/Abcdef12",
    created: true,
  };
  fetcher.mockResolvedValueOnce(Response.json(saved, { status: 201 }));
  expect(await saveScene(scene)).toEqual(saved);
  expect(fetcher).toHaveBeenLastCalledWith("/api/scenes", {
    method: "POST",
    mode: "same-origin",
    headers: { "X-HP": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ scene }),
    signal: undefined,
  });
});

test("gets a validated scene without mutation headers", async () => {
  const id = "Abcdef12";
  fetcher.mockResolvedValueOnce(Response.json({ id, scene }));
  await expect(getScene(id)).resolves.toEqual({ id, scene });
  expect(fetcher).toHaveBeenLastCalledWith(`/api/scenes/${id}`, {
    method: "GET",
    mode: "same-origin",
    headers: undefined,
    body: undefined,
    signal: undefined,
  });

  fetcher.mockResolvedValueOnce(Response.json({ id, scene: { v: 99 } }));
  await expect(getScene(id)).rejects.toMatchObject({
    code: "invalid_response",
  });
});

test("maps the server error body and Retry-After seconds", async () => {
  fetcher.mockResolvedValueOnce(
    Response.json(
      { error: { code: "rate_limited", message: "Too many requests" } },
      { status: 429, headers: { "Retry-After": "82" } },
    ),
  );
  await expect(saveScene(scene)).rejects.toMatchObject({
    name: "ApiError",
    code: "rate_limited",
    message: "Too many requests",
    status: 429,
    retryAfterSec: 82,
  });
});

test("maps a disconnected server and non-JSON proxy response", async () => {
  fetcher.mockRejectedValueOnce(new TypeError("fetch failed"));
  await expect(saveScene(scene)).rejects.toBeInstanceOf(ApiError);
  fetcher.mockRejectedValueOnce(new TypeError("fetch failed"));
  await expect(saveScene(scene)).rejects.toMatchObject({
    code: "network",
    status: 0,
  });
  fetcher.mockResolvedValueOnce(new Response("Bad gateway", { status: 502 }));
  await expect(saveScene(scene)).rejects.toMatchObject({
    code: "http_error",
    status: 502,
  });
});

test("requests a scene preview with the current scene and cancellation signal", async () => {
  const signal = new AbortController().signal;
  const result = {
    scene,
    source: "server" as const,
    model: "free",
    clamped: ["thunder.distance"],
    usage: { total_tokens: 32 },
  };
  fetcher.mockResolvedValueOnce(Response.json(result));
  expect(await nl("distant thunder", scene, signal)).toEqual(result);
  expect(fetcher).toHaveBeenLastCalledWith("/api/nl", {
    method: "POST",
    mode: "same-origin",
    headers: { "X-HP": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: "distant thunder", scene }),
    signal,
  });
});
test.each([
  [400, "invalid_request"],
  [401, "llm_not_connected"],
  [401, "llm_key_rejected"],
  [402, "llm_payment_required"],
  [413, "body_too_large"],
  [422, "llm_invalid"],
  [429, "rate_limited"],
  [429, "fallback_quota_exhausted"],
  [502, "llm_upstream_error"],
  [504, "llm_timeout"],
] as const)("prompt response %i carries %s", async (status, code) => {
  fetcher.mockResolvedValueOnce(
    Response.json(
      { error: { code, message: "Unavailable" } },
      { status, headers: { "Retry-After": "720" } },
    ),
  );
  await expect(nl("rain")).rejects.toMatchObject({
    status,
    code,
    retryAfterSec: status === 429 ? 720 : undefined,
  });
});

test("sends a v2 base with mixer state and accepts a layered result and notes", async () => {
  const base = MixSchema.parse({
    v: 2,
    name: "Cabin",
    layers: [
      { type: "rain", gain: -8 },
      { type: "fire", solo: true },
    ],
  });
  const result = {
    scene: base,
    notes: ["Wind outside."],
    source: "user" as const,
    model: "custom",
    clamped: [],
  };
  fetcher.mockResolvedValueOnce(Response.json(result));
  expect(await nl("turn down the rain", base)).toEqual(result);
  expect(fetcher.mock.lastCall?.[1]?.body).toBe(
    JSON.stringify({ prompt: "turn down the rain", base }),
  );
});
