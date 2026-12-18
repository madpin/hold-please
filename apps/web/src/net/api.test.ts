import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createDefaultScene } from "@hold-please/scene";
import { ApiError, getScene, saveScene } from "./api";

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
