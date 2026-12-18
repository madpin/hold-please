// Tests for scene validation, normalization, presets, and hashing.
import { describe, expect, test } from "bun:test";
import { sha256Hex } from "./canonical";
import {
  canonicalSceneJSON,
  clampScene,
  createDefaultScene,
  formatParameterValue,
  getPreset,
  hashScene,
  PARAMS,
  type Parameter,
  PRESETS,
  SceneSchema,
  upgradeScene,
} from "./index";

const { seed, ...groups } = PARAMS;
const parameters: Array<[string, Parameter]> = [
  ["seed", seed],
  ...Object.entries(groups).flatMap(([group, entries]) =>
    Object.entries(entries).map(([field, param]): [string, Parameter] => [
      `${group}.${field}`,
      param,
    ]),
  ),
];

function inputFor(path: string, value: unknown): unknown {
  const [group, field] = path.split(".");
  return field ? { [group]: { [field]: value } } : { [group]: value };
}

function valueAt(value: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (object, key) => (object as Record<string, unknown>)[key],
      value,
    );
}

const available = new Set([
  "rain.intensity",
  "rain.distance",
  "rain.width",
  "rain.closeness",
  "rain.dropSize",
  "surfaces.water",
  "surfaces.plants",
  "surfaces.asphalt",
  "surfaces.window",
  "surfaces.metal",
  "surfaces.canvas",
  "surfaces.umbrella",
  "surfaces.wood",
  "surfaces.gutter",
  "master.tone",
  "thunder.rate",
  "thunder.distance",
  "thunder.spread",
  "thunder.power",
  "thunder.roll",
  "thunder.delayMode",
  "env.temperature",
  "wind.speed",
  "wind.gustiness",
  "wind.direction",
  "wind.howl",
  "wind.rustle",
  "env.listener",
  "env.space",
  "env.reverb",
  "director.windCoupling",
  "director.evolution",
  "director.arcMin",
  "director.loop",
  "rain.variability",
]);

describe("parameter table", () => {
  for (const [path, param] of parameters) {
    test(path, () => {
      const actual = valueAt(createDefaultScene(), path);
      if (typeof param.default !== "function")
        expect(actual).toBe(param.default);
      expect(param.available).toBe(available.has(path));

      switch (param.kind) {
        case "number":
          expect(Number(actual)).toBeGreaterThanOrEqual(param.min);
          expect(Number(actual)).toBeLessThanOrEqual(param.max);
          for (const [invalid, limit] of [
            [param.min - 1, param.min],
            [param.max + 1, param.max],
          ]) {
            const input = inputFor(path, invalid);
            expect(SceneSchema.safeParse(input).success).toBe(false);
            expect(valueAt(clampScene(input), path)).toBe(limit);
          }
          break;
        case "choice":
          expect(param.values).toContain(param.default);
          for (const choice of param.values) {
            expect(SceneSchema.safeParse(inputFor(path, choice)).success).toBe(
              true,
            );
          }
          break;
        case "boolean":
          expect(
            SceneSchema.safeParse(inputFor(path, !param.default)).success,
          ).toBe(true);
      }
    });
  }
});

test("strict validation and permissive normalization", () => {
  expect(SceneSchema.parse({ seed: 42 })).toEqual(createDefaultScene(42));
  expect(SceneSchema.safeParse({ rain: { unknown: 1 } }).success).toBe(false);
  expect(SceneSchema.safeParse({ volume: 0.9 }).success).toBe(false);
  expect(SceneSchema.safeParse({ seed: 1.5 }).success).toBe(false);

  const normalized = clampScene({
    v: 9,
    name: `  Night\n${"x".repeat(90)}  `,
    seed: 42.9,
    rain: { unknown: 1, distance: -3, width: "0.5" },
    env: { listener: "submarine" },
    thunder: false,
    director: { loop: "false" },
    volume: 0.9,
  });

  expect(normalized).toEqual({
    ...createDefaultScene(42),
    name: `Night${"x".repeat(55)}`,
    rain: { ...createDefaultScene(42).rain, distance: 0 },
  });
});

test("normalization accepts arbitrary JSON", () => {
  let state = 48271;
  function next(limit: number) {
    state = (state * 48271) % 2147483647;
    return state % limit;
  }

  const keys = [
    ...new Set(parameters.flatMap(([path]) => path.split("."))),
    "name",
    "v",
    "unknown",
  ];
  function randomJSON(depth: number): unknown {
    switch (next(depth ? 6 : 4)) {
      case 0:
        return null;
      case 1:
        return next(2) === 0;
      case 2:
        return (next(4000) - 2000) / 10;
      case 3:
        return keys[next(keys.length)];
      case 4:
        return [randomJSON(depth - 1), randomJSON(depth - 1)];
      default:
        return Object.fromEntries(
          Array.from({ length: next(8) }, () => [
            keys[next(keys.length)],
            randomJSON(depth - 1),
          ]),
        );
    }
  }

  for (let count = 0; count < 500; count++) {
    const scene = clampScene(randomJSON(4));
    expect(SceneSchema.safeParse(scene).success).toBe(true);
    expect(clampScene(scene)).toEqual(scene);
  }

  const polluted = clampScene(
    JSON.parse('{"__proto__":{"evil":true},"rain":{"constructor":1}}'),
  );
  expect(Object.hasOwn(polluted, "__proto__")).toBe(false);
  expect(Object.hasOwn(polluted.rain, "constructor")).toBe(false);
});

test("canonical JSON and SHA-256 are stable across key ordering", () => {
  const original = {
    seed: 42,
    rain: { intensity: 0.5, width: 0.7 },
  };
  const reordered = { rain: { width: 0.7, intensity: 0.5 }, seed: 42 };
  expect(canonicalSceneJSON(original)).toBe(canonicalSceneJSON(reordered));
  expect(canonicalSceneJSON(original)).toBe(
    canonicalSceneJSON(createDefaultScene(42)),
  );
  expect(hashScene(original)).toBe(hashScene(reordered));
  expect(hashScene(original)).not.toBe(
    hashScene({ ...original, name: "Dusk" }),
  );
  expect(hashScene(original)).toBe(
    "825209b29dc88114007a3ee8f88dc4242fae78ac70f5568cb91c7e4dd8ed4930",
  );
  expect(sha256Hex("abc")).toBe(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  expect(
    Buffer.byteLength(canonicalSceneJSON({ seed: 42, name: "雨".repeat(60) })),
  ).toBeLessThan(8 * 1024);
});

test("upgrades old and unversioned scenes idempotently", () => {
  const expected = {
    ...createDefaultScene(42),
    rain: { ...createDefaultScene(42).rain, intensity: 1 },
  };
  expect(upgradeScene({ v: 0, seed: 42, rain: { intensity: 2 } })).toEqual(
    expected,
  );
  expect(upgradeScene('{"seed":42,"rain":{"intensity":2}}')).toEqual(expected);
  expect(upgradeScene(upgradeScene(expected))).toEqual(expected);
  expect(() => upgradeScene({ v: 2 })).toThrow(
    "Unsupported scene schema version",
  );
});

test("all documented preset IDs resolve to valid scenes", () => {
  const ids = [
    "drizzle-leaves",
    "tin-roof-night",
    "window-storm",
    "distant-thunderstorm",
    "tent-downpour",
    "car-rain",
    "forest-after-rain",
    "city-street-night",
    "porch-summer-storm",
  ];
  expect(Object.keys(PRESETS)).toEqual(ids);
  for (const id of ids) {
    const scene = getPreset(id);
    expect(scene).toBeDefined();
    expect(SceneSchema.safeParse(scene).success).toBe(true);
  }
  expect(getPreset("toString")).toBeUndefined();
});

test("formats physical units and other display values", () => {
  expect(formatParameterValue("rain.intensity", 0.5)).toBe("3.2 mm/h");
  expect(formatParameterValue("rain.distance", 1)).toBe("800 m");
  expect(formatParameterValue("thunder.distance", 6.4)).toBe("6.4 km");
  expect(formatParameterValue("env.temperature", 15)).toBe("15 °C");
  expect(formatParameterValue("director.loop", false)).toBe("Off");
});

test("thunder.rate clamps to 60 and 12 stays valid", () => {
  const input = (rate: number) => ({ thunder: { rate } });
  expect(SceneSchema.safeParse(input(12)).success).toBe(true);
  expect(SceneSchema.safeParse(input(60)).success).toBe(true);
  expect(SceneSchema.safeParse(input(61)).success).toBe(false);
  expect(clampScene(input(61)).thunder.rate).toBe(60);
  expect(clampScene(input(12)).thunder.rate).toBe(12);
});
