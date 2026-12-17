// Offline evaluation corpus, ranking and missing-key behavior.
import { expect, spyOn, test } from "bun:test";
import { main, prompts, summarize } from "./nl-eval";

test("twenty bounded prompts and a no-network missing-key exit", async () => {
  expect(new Set(prompts).size).toBe(20);
  expect(prompts.every((p) => p.length > 0 && p.length <= 500)).toBe(true);
  const log = spyOn(console, "log").mockImplementation(() => {});
  try {
    await main({}, []);
    expect(log.mock.calls.flat().join(" ")).toContain("pending a key");
  } finally {
    log.mockRestore();
  }
});
test("sorts by strict validity then median latency and counts adjustments", () => {
  const base = { prompt: 1, complete: true, mode: "prompt" as const };
  const rows = summarize([
    { ...base, model: "fast", ms: 2 },
    { ...base, model: "slow", ms: 3 },
    { ...base, model: "mixed", ms: 1, clamped: ["wind.speed"] },
    { model: "mixed", prompt: 2, ms: 20, error: "llm_invalid" },
  ]);
  expect(rows.map((r) => r.model)).toEqual(["fast", "slow", "mixed"]);
  expect(rows[2]).toMatchObject({
    validRate: 0,
    p50: 1,
    p95: 20,
    normalized: 1,
    failed: 1,
    rungs: { prompt: 1 },
    clamps: { "wind.speed": 1 },
    errors: { llm_invalid: 1 },
  });
});
