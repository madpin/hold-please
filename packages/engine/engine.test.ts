// Tests for the engine package entry point.

import { expect, test } from "bun:test";
import { ENGINE_VERSION } from "./src";

test("exports an engine version", () => {
  expect(ENGINE_VERSION).toBe(1);
});
