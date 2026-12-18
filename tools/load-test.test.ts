import { expect, test } from "bun:test";
import {
  AbortDetector,
  assignKinds,
  budgetChecks,
  classifyScene,
  costSum,
  kindCost,
  LoadError,
  mixFor,
  parseMixRatio,
  percentile,
  rateSchedule,
  renderMarkdown,
  selectProbe,
} from "./load-test";

test("percentiles use nearest rank without mutating samples", () => {
  const values = [20, 1, 10, 4];
  expect(percentile(values, 0.5)).toBe(4);
  expect(percentile(values, 0.95)).toBe(20);
  expect(percentile([], 0.99)).toBeUndefined();
  expect(values).toEqual([20, 1, 10, 4]);
});

test("abort detector excludes capacity responses and expires old errors", () => {
  const detector = new AbortDetector();
  expect(detector.response(0, 500)).toBeUndefined();
  expect(detector.response(10_001, 503, true)).toBeUndefined();
  for (let index = 0; index < 4; index++) {
    expect(detector.response(10_002 + index, 502)).toBeUndefined();
  }
  expect(detector.response(10_009, 503)).toContain("Five unexpected 5xx");
  expect(detector.unexpected5xx).toBe(6);
});

test("health abort requires consecutive failures", () => {
  const detector = new AbortDetector();
  expect(detector.health(200, 3001)).toBeUndefined();
  expect(detector.health(200, 3000)).toBeUndefined();
  expect(detector.health(503, 2)).toBeUndefined();
  expect(detector.health(undefined, 2)).toContain("consecutive health");
});

test("open-loop schedule spaces requests inside each ramp stage", () => {
  expect([...rateSchedule(3000, [1, 2, 4])]).toEqual([
    0, 1000, 1500, 2000, 2250, 2500, 2750,
  ]);
  expect([...rateSchedule(1000, [0])]).toEqual([]);
  expect([...rateSchedule(1000, [2.5])]).toEqual([0, 400, 800]);
});

test("markdown identifies partial runs and escapes table content", () => {
  const output = renderMarkdown({
    label: "Local",
    base: "http://localhost:3199",
    date: "2026-12-18T10:00:00Z",
    flags: {},
    state: "ABORTED",
    reason: "Health check failed",
    notices: [],
    requests: {},
    streams: [
      {
        id: "scene|1",
        format: "mp3",
        status: 200,
        bytes: 320_000,
        steadyBytesPerSec: 16_000,
      },
    ],
    health: { count: 2, failures: 2, max: 3001 },
    limits: [],
    stats: [],
    statsErrors: 0,
    checks: [{ name: "Health", pass: false }],
  });
  expect(output).toContain("**ABORTED** — Health check failed");
  expect(output).toContain(
    "| scene\\|1 | — | — | mp3 | 200 | — | 320000 | 16000.0 | PASS |",
  );
  expect(output).toContain("- **FAIL** Health");
});

test("mix ratio parsing accepts rain:fire:both and rejects bad input", () => {
  expect(parseMixRatio("1:0:0")).toEqual({ rain: 1, fire: 0, both: 0 });
  expect(parseMixRatio("0:1.5:2")).toEqual({ rain: 0, fire: 1.5, both: 2 });
  const invalid = ["", "1:2", "1:2:3:4", "0:0:0", "a:1:1", "-1:1:1", "1::1"];
  for (const bad of invalid)
    expect(() => parseMixRatio(bad)).toThrow(LoadError);
});

test("kinds are split by largest remainder and interleaved", () => {
  expect(assignKinds({ rain: 1, fire: 0, both: 0 }, 3)).toEqual([
    "rain",
    "rain",
    "rain",
  ]);
  expect(assignKinds({ rain: 0, fire: 1, both: 1 }, 2)).toEqual([
    "fire",
    "rain+fire",
  ]);
  const kinds = assignKinds({ rain: 1, fire: 1, both: 2 }, 8);
  expect(kinds.filter((kind) => kind === "rain+fire")).toHaveLength(4);
  expect(kinds.filter((kind) => kind === "fire")).toHaveLength(2);
  expect(assignKinds({ rain: 0, fire: 0, both: 1 }, 5)).toEqual(
    Array(5).fill("rain+fire"),
  );
  expect(assignKinds({ rain: 1, fire: 1, both: 1 }, 0)).toEqual([]);
});

test("fire mixes get distinct seeds and costs follow the layers", () => {
  expect(mixFor("fire", 5).seed).toBe(5);
  expect(mixFor("rain+fire", 6).layers.map(({ type }) => type)).toEqual([
    "rain",
    "fire",
  ]);
  expect(kindCost("rain")).toBe(1);
  expect(kindCost("rain+fire")).toBeGreaterThan(kindCost("fire"));
  expect(costSum([0.1, 0.2, 1])).toBe(1.3);
});

test("the capacity probe costs more than the units left", () => {
  expect(selectProbe(0, true)).toMatchObject({
    kind: "rain",
    expectCapacity: true,
  });
  const one = selectProbe(1, true);
  expect(one.expectCapacity).toBe(true);
  expect(one.cost).toBeGreaterThan(1);
  expect(selectProbe(1, false)).toMatchObject({
    kind: "rain",
    expectCapacity: false,
  });
  expect(selectProbe(10, true)).toMatchObject({ expectCapacity: false });
});

test("budget checks are informational and need stats", () => {
  expect(budgetChecks([], 80, 256)).toEqual([]);
  const stats = [{ timestamp: "t", cpu: 81, memory: 100 }];
  const [cpu, memory] = budgetChecks(stats, 80, 256);
  expect(cpu).toMatchObject({ pass: false, informational: true });
  expect(memory).toMatchObject({ pass: true, informational: true });
});

test("markdown lists broadcast kinds, costs and the cost sum", () => {
  const output = renderMarkdown({
    label: "Mix",
    base: "http://localhost:3000",
    date: "2026-12-18T10:00:00Z",
    flags: {},
    state: "COMPLETED",
    notices: [],
    requests: {},
    streams: [
      {
        id: "aaaaaaaa",
        kind: "fire",
        renderCost: 1,
        format: "mp3",
        status: 200,
        bytes: 1,
      },
      {
        id: "bbbbbbbb",
        kind: "rain+fire",
        renderCost: 2,
        format: "mp3",
        status: 503,
        bytes: 0,
      },
    ],
    broadcasts: [
      { id: "aaaaaaaa", kind: "fire", renderCost: 1 },
      { id: "bbbbbbbb", kind: "rain+fire", renderCost: 2 },
    ],
    maxRenderUnits: 3,
    health: { count: 1, failures: 0, max: 5 },
    limits: [],
    stats: [],
    statsErrors: 0,
    checks: [{ name: "CPU", pass: false, informational: true }],
  });
  expect(output).toContain("| aaaaaaaa | fire | 1 | 1 |");
  expect(output).toContain("| bbbbbbbb | rain+fire | 2 | 0 |");
  expect(output).toContain("Render cost sum 1 of 3 units (1 of 2 broadcasts");
  expect(output).toContain("- **WARN** CPU (informational)");
});

test("supplied scenes are costed from the scene itself", () => {
  expect(classifyScene({ v: 1, name: "rain" })).toEqual({
    kind: "rain",
    renderCost: 1,
  });
  expect(classifyScene(undefined)).toEqual({ kind: "rain", renderCost: 1 });
  const fire = classifyScene(mixFor("fire", 1));
  expect(fire.kind).toBe("fire");
  expect(fire.renderCost).toBe(kindCost("fire"));
  const both = classifyScene(mixFor("rain+fire", 2));
  expect(both.kind).toBe("rain+fire");
  expect(both.renderCost).toBe(kindCost("rain+fire"));
  const muted = structuredClone(mixFor("rain+fire", 3));
  for (const layer of muted.layers)
    if (layer.type === "rain") layer.mute = true;
  expect(classifyScene(muted)).toEqual({
    kind: "rain+fire",
    renderCost: kindCost("fire"),
  });
});
