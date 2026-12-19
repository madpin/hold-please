import { expect, test } from "bun:test";
import { createDefaultScene, MIX_PRESETS } from "@hold-please/scene";
import { ApiError } from "../net/api";
import { splitAny } from "../state/layers";
import { FIRE_REFUSED, isFireRefused } from "./ShareSheet";

test("a feature_disabled save is recognised and the fire-free copy is a v1 scene", () => {
  const refused = new ApiError("feature_disabled", "x", 400);
  expect(isFireRefused(refused)).toBe(true);
  expect(isFireRefused(new ApiError("invalid_scene", "x", 400))).toBe(false);
  expect(FIRE_REFUSED).toContain("fire scenes");
  const hearth = MIX_PRESETS["mix/hearth-rain"];
  expect(splitAny(hearth).scene.v).toBe(1);
  expect(splitAny(createDefaultScene(1)).scene.v).toBe(1);
});
