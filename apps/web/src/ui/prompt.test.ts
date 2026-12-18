import { expect, test } from "bun:test";
import { createDefaultScene } from "@hold-please/scene";
import { ApiError } from "../net/api";
import { changes, needsConnection, promptError, promptReducer } from "./prompt";

const scene = createDefaultScene(1);
test("diff uses control units and ignores seed and name", () => {
  const next = structuredClone(scene);
  next.name = "Far thunder";
  next.seed = 2;
  next.rain.distance = 0;
  next.thunder.rate = 2;
  next.surfaces.metal = 0.3;
  expect(changes(scene, next).map(({ path, after }) => [path, after])).toEqual([
    ["rain.distance", "2 m"],
    ["surfaces.metal", "30%"],
    ["thunder.rate", "2 strikes/min"],
  ]);
});
test("shared credentials allow prompts and a rejected key overrides status", () => {
  const shared = {
    connected: false,
    provider: "openrouter",
    source: "server",
  } as const;
  expect(needsConnection(shared)).toBe(false);
  expect(needsConnection({ ...shared, source: "user" })).toBe(false);
  expect(needsConnection({ ...shared, source: "none" })).toBe(true);
  expect(
    needsConnection(shared, new ApiError("llm_key_rejected", "", 401)),
  ).toBe(true);
});
test("cancel ignores late responses; retry, apply and undo retain the previous scene", () => {
  const pending = promptReducer({ kind: "idle" }, { type: "send" });
  const result = {
    scene,
    model: "free",
    source: "server" as const,
    clamped: [],
  };
  const idle = promptReducer(pending, { type: "reset" });
  expect(promptReducer(idle, { type: "received", result })).toBe(idle);
  const failed = promptReducer(pending, { type: "failed", error: "network" });
  expect(failed.kind).toBe("error");
  const preview = promptReducer(promptReducer(failed, { type: "send" }), {
    type: "received",
    result,
  });
  expect(preview).toEqual({ kind: "preview", result });
  const previous = { scene: createDefaultScene(2), preset: "" };
  const applied = promptReducer(preview, { type: "apply", previous });
  expect(applied).toEqual({ kind: "applied", previous });
  expect(promptReducer(applied, { type: "undo" })).toEqual(idle);
});
test("daily quota and ordinary rate limits have distinct recovery messages", () => {
  expect(promptError(new ApiError("rate_limited", "", 429, 720))).toContain(
    "12 min",
  );
  expect(
    promptError(new ApiError("fallback_quota_exhausted", "", 429, 720)),
  ).toContain("connect your own");
});
