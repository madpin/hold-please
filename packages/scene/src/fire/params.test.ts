// Tests for the fire parameter table and schema constants.
import { expect, test } from "bun:test";
import { PARAMS } from "../params";
import { FIRE_DIRECTOR_VERSION } from "./chunk";
import { FIRE_COST } from "./cost";
import { FIRE_GROUPS, FIRE_PARAMS, FOLEY_TOGGLE_LEVEL } from "./params";

const groups = Object.entries(FIRE_PARAMS);
const params = groups.flatMap(([group, entries]) =>
  Object.entries(entries).map(
    ([key, param]) => [`${group}.${key}`, param] as const,
  ),
);

test("pins the ordered fire parameter table", () => {
  expect(FIRE_GROUPS).toEqual([
    "fire",
    "fuel",
    "burn",
    "stove",
    "flue",
    "room",
    "foley",
    "life",
    "look",
  ]);
  expect(Object.keys(FIRE_PARAMS)).toEqual([...FIRE_GROUPS]);
  expect(groups.map(([, entries]) => Object.keys(entries).length)).toEqual([
    4, 7, 6, 3, 3, 3, 5, 6, 5,
  ]);
  expect(params).toHaveLength(42);
  expect(
    params.map(([id, param]) =>
      param.kind === "number"
        ? [
            id,
            param.kind,
            param.label,
            param.min,
            param.max,
            param.default,
            param.unit,
          ]
        : [
            id,
            param.kind,
            param.label,
            param.values.join(" "),
            param.default,
            param.unit,
          ],
    ),
  ).toEqual([
    ["fire.intensity", "number", "Intensity", 0, 1, 0.6, ""],
    ["fire.size", "number", "Size", 0, 1, 0.4, ""],
    ["fire.distance", "number", "Distance", 0.3, 30, 2.5, "m"],
    [
      "fire.housing",
      "choice",
      "Housing",
      "hearth stove wall pit chiminea camp candle torch forge sauna",
      "hearth",
      "",
    ],
    [
      "fuel.species",
      "choice",
      "Wood",
      "mixed pine oak birch cedar fruit",
      "mixed",
      "",
    ],
    ["fuel.logSize", "number", "Log size", 4, 40, 14, "cm"],
    ["fuel.moisture", "number", "Dampness", 0, 1, 0.15, "% MC"],
    ["fuel.resin", "number", "Resin", 0, 1, 0.3, ""],
    ["fuel.gas", "number", "Gas", 0, 1, 0, ""],
    ["fuel.coal", "number", "Coal", 0, 1, 0, ""],
    ["fuel.electric", "number", "Electric", 0, 1, 0, ""],
    ["burn.crackle", "number", "Crackle", 0, 1, 0.6, ""],
    ["burn.pop", "number", "Pop size", 0, 1, 0.5, ""],
    ["burn.roar", "number", "Body", 0, 1, 0.6, ""],
    ["burn.hiss", "number", "Hiss", 0, 1, 0.3, ""],
    ["burn.flicker", "number", "Flicker", 0, 1, 0.5, ""],
    ["burn.width", "number", "Stereo width", 0, 1, 0.5, ""],
    ["stove.door", "number", "Door", 0, 1, 1, ""],
    ["stove.iron", "number", "Iron ticking", 0, 1, 0.5, ""],
    ["stove.air", "number", "Air vent", 0, 1, 0.5, ""],
    ["flue.draft", "number", "Draft", 0, 1, 0.4, ""],
    ["flue.moan", "number", "Flue moan", 0, 1, 0.2, ""],
    ["flue.length", "number", "Flue length", 2, 12, 5, "m"],
    ["room.kind", "choice", "Room", "living cabin hall outdoors", "living", ""],
    ["room.size", "number", "Room size", 0, 1, 0.4, ""],
    ["room.windowOpen", "number", "Window ajar", 0, 1, 0, ""],
    ["foley.poker", "number", "Poker", 0, 1, 0, ""],
    ["foley.kettle", "number", "Kettle", 0, 1, 0, ""],
    ["foley.clock", "number", "Clock", 0, 1, 0, ""],
    ["foley.purr", "number", "Cat purr", 0, 1, 0, ""],
    ["foley.night", "number", "Night ambience", 0, 1, 0, ""],
    ["life.mode", "choice", "Lifecycle", "tended steady sleep", "tended", ""],
    ["life.start", "choice", "Start", "kindle burning embers", "burning", ""],
    ["life.arcMin", "number", "Cycle length", 5, 120, 25, "min"],
    ["life.logs", "number", "Log feeding", 0, 1, 0.5, ""],
    ["life.collapse", "number", "Settling", 0, 1, 0.5, ""],
    ["life.sleepMin", "number", "Sleep burn-down", 10, 480, 60, "min"],
    ["look.glow", "number", "Ember glow", 0, 1, 0.6, ""],
    ["look.smoke", "number", "Smoke", 0, 1, 0.4, ""],
    ["look.sparks", "number", "Sparks", 0, 1, 0.5, ""],
    ["look.haze", "number", "Heat haze", 0, 1, 0.5, ""],
    [
      "look.tint",
      "choice",
      "Flame tint",
      "natural amber rose violet green blue",
      "natural",
      "",
    ],
  ]);
});

test("sets availability and disclosure levels for every fire parameter", () => {
  const simpleIds = new Set([
    "fire.intensity",
    "fire.size",
    "fire.distance",
    "fire.housing",
    "fuel.species",
    "fuel.moisture",
    "burn.crackle",
    "stove.door",
    "room.kind",
    "foley.poker",
    "foley.kettle",
    "foley.clock",
    "foley.purr",
    "foley.night",
    "life.mode",
  ]);
  expect(params.filter(([id]) => simpleIds.has(id))).toHaveLength(
    simpleIds.size,
  );
  for (const [id, param] of params) {
    expect(param.available).toBe(true);
    expect(param.level).toBe(simpleIds.has(id) ? "simple" : "advanced");
  }
});

test("uses valid defaults and continuous numeric ranges", () => {
  for (const [, param] of params) {
    if (param.kind === "number") {
      expect(param.integer).toBe(false);
      expect(param.default).toBeGreaterThanOrEqual(param.min);
      expect(param.default).toBeLessThanOrEqual(param.max);
    } else {
      expect(param.values).toContain(param.default);
    }
  }
});

test("defaults foley to off and pins its toggle levels", () => {
  expect(FOLEY_TOGGLE_LEVEL).toEqual({
    poker: 0.5,
    kettle: 0.5,
    clock: 0.4,
    purr: 0.4,
    night: 0.5,
  });
  expect(Object.keys(FOLEY_TOGGLE_LEVEL)).toEqual(
    Object.keys(FIRE_PARAMS.foley),
  );
  for (const param of Object.values(FIRE_PARAMS.foley)) {
    expect(param.default).toBe(0);
  }
});

test("preserves v1 parameter metadata and keeps fire group names distinct", () => {
  const { seed, ...rainGroups } = PARAMS;
  expect(PARAMS.env.space.values).toEqual([
    "auto",
    "field",
    "street",
    "forest",
    "room",
    "car",
    "none",
  ]);
  for (const param of [
    seed,
    ...Object.values(rainGroups).flatMap((group) => Object.values(group)),
  ]) {
    expect(param).not.toHaveProperty("level");
  }
  expect(new Set(FIRE_GROUPS).size).toBe(FIRE_GROUPS.length);
  for (const group of FIRE_GROUPS) {
    expect(rainGroups).not.toHaveProperty(group);
  }
});

test("sets the fire cost and director version", () => {
  expect(typeof FIRE_COST).toBe("number");
  expect(FIRE_COST).toBeGreaterThan(0);
  expect(FIRE_DIRECTOR_VERSION).toBe(1);
});
