import { describe, expect, test } from "bun:test";
import {
  FIRE_PARAMS,
  type FireParams,
  MixSchema,
  PARAMS,
  type Parameter,
  type ParameterPath,
} from "@hold-please/scene";
import {
  FIRE_TABS,
  fireTabControls,
  fireTabs,
  groups,
  isParamSimple,
  isParamVisible,
  visibleFireParams,
  woodFraction,
} from "./groups";

// The implementation before fire groups, kept as the reference for rain.
function previousGroups(
  table: Record<string, Parameter | Record<string, Parameter>>,
) {
  const layout: Record<string, string> = {
    rain: "Rain",
    surfaces: "Surfaces",
    thunder: "Thunder",
    wind: "Wind",
    env: "Environment",
    director: "Director",
  };
  const result: Record<string, { path: ParameterPath; param: Parameter }[]> =
    {};
  for (const [section, value] of Object.entries(table)) {
    const name = layout[section] ?? "Advanced";
    const entries: [string, Parameter][] =
      "kind" in value
        ? [[section, value as Parameter]]
        : Object.entries(value).map(([k, p]) => [`${section}.${k}`, p]);
    for (const [path, param] of entries)
      if (param.available) {
        result[name] ??= [];
        result[name].push({ path: path as ParameterPath, param });
      }
  }
  return result;
}

function defaults(): FireParams {
  const [fire] = MixSchema.parse({ v: 2, layers: [{ type: "fire" }] }).layers;
  if (fire?.type !== "fire") throw new Error("expected fire");
  return fire.params;
}
type FirePatch = { [G in keyof FireParams]?: Partial<FireParams[G]> };
function fire(patch: FirePatch): FireParams {
  const base = defaults();
  for (const [group, values] of Object.entries(patch))
    Object.assign(base[group as keyof FireParams], values);
  return base;
}
const rain = { rainLayerPresent: true };
const noRain = { rainLayerPresent: false };
const HOUSINGS = [...FIRE_PARAMS.fire.housing.values];
const STOVE: string[] = ["stove", "sauna", "forge", "chiminea"];
const FLUE: string[] = ["hearth", "stove", "chiminea", "forge", "sauna"];
const KETTLE: string[] = ["hearth", "stove", "sauna"];
const NIGHT: string[] = ["camp", "pit", "chiminea"];

describe("groups()", () => {
  test("the rain table gives exactly the previous result", () => {
    const now = groups();
    expect(now).toEqual(previousGroups(PARAMS));
    expect(Object.keys(now)).toEqual(Object.keys(previousGroups(PARAMS)));
  });

  test("the fire table maps to the fire tabs", () => {
    const tabs = groups(FIRE_PARAMS);
    expect(Object.keys(tabs).sort()).toEqual([...FIRE_TABS].sort());
    expect(tabs.Fire.map((c): string => c.path)).toEqual([
      "fire.intensity",
      "fire.size",
      "fire.distance",
      "fire.housing",
    ]);
    expect(tabs.Sound.map((c): string => c.path)).toEqual([
      "burn.crackle",
      "burn.pop",
      "burn.roar",
      "burn.hiss",
      "burn.flicker",
      "burn.width",
      "flue.draft",
      "flue.moan",
      "flue.length",
    ]);
    // `room.kind` is a parameter, not a group-level parameter.
    expect(tabs.Room.map((c): string => c.path)).toEqual([
      "room.kind",
      "room.size",
      "room.windowOpen",
    ]);
    const listed = Object.values(tabs).flat().length;
    expect(listed).toBe(Object.values(FIRE_PARAMS).flatMap(Object.keys).length);
  });

  test("unknown groups and unavailable parameters", () => {
    const number = PARAMS.rain.intensity;
    const tabs = groups({
      extra: { a: number },
      fire: { x: { ...number, available: false } },
    });
    expect(tabs).toEqual({
      Advanced: [{ path: "extra.a" as ParameterPath, param: number }],
    });
  });
});

describe("Simple and Advanced", () => {
  test("levels come from the table", () => {
    expect(isParamSimple("fire.intensity")).toBe(true);
    expect(isParamSimple("fuel.moisture")).toBe(true);
    expect(isParamSimple("fuel.gas")).toBe(false);
    expect(isParamSimple("look.tint")).toBe(false);
    expect(isParamSimple("rain.intensity")).toBe(false);
    expect(isParamSimple("nope.nope")).toBe(false);
  });

  test("the simple view of the default hearth", () => {
    const simple = visibleFireParams(defaults(), noRain, { advanced: false });
    expect(simple.map((c): string => c.path)).toEqual([
      "fire.intensity",
      "fire.size",
      "fire.distance",
      "fire.housing",
      "fuel.species",
      "fuel.moisture",
      "burn.crackle",
      "room.kind",
      "life.mode",
      "foley.poker",
      "foley.kettle",
      "foley.clock",
      "foley.purr",
    ]);
  });
});

describe("3.6 gating", () => {
  test.each(HOUSINGS)("stove.* for housing %s", (housing) => {
    const shown = STOVE.includes(housing);
    const door = housing === "stove";
    const values = fire({ fire: { housing } });
    expect(isParamVisible("stove.iron", values, rain)).toBe(shown);
    expect(isParamVisible("stove.air", values, rain)).toBe(shown);
    expect(isParamVisible("stove.door", values, rain)).toBe(door);
    expect(fireTabs(values, rain).includes("Stove")).toBe(shown);
  });

  test.each(HOUSINGS)("flue.* for housing %s", (housing) => {
    const shown = FLUE.includes(housing);
    const values = fire({ fire: { housing } });
    for (const path of ["flue.draft", "flue.moan", "flue.length"])
      expect(isParamVisible(path, values, rain)).toBe(shown);
  });

  const woodPaths = [
    "fuel.logSize",
    "fuel.species",
    "fuel.resin",
    "fuel.moisture",
    "burn.crackle",
    "burn.pop",
  ];
  const blendPaths = ["fuel.gas", "fuel.coal", "fuel.electric", "burn.roar"];
  const blends: [string, FirePatch["fuel"], boolean][] = [
    ["all wood", {}, true],
    ["gas 0.89", { gas: 0.89 }, true],
    ["gas 0.9", { gas: 0.9 }, false],
    ["coal 0.5 + electric 0.39", { coal: 0.5, electric: 0.39 }, true],
    ["coal 0.5 + electric 0.45", { coal: 0.5, electric: 0.45 }, false],
    ["electric 1", { electric: 1 }, false],
  ];
  test.each(blends)("wood params with %s", (_, fuel, shown) => {
    const values = fire({ fuel });
    expect(woodFraction(values.fuel) > 0.1).toBe(shown);
    for (const path of woodPaths)
      expect(isParamVisible(path, values, rain)).toBe(shown);
    for (const path of blendPaths)
      expect(isParamVisible(path, values, rain)).toBe(true);
  });

  const tints: [number, boolean][] = [
    [0, false],
    [0.1, false],
    [0.11, true],
    [1, true],
  ];
  test.each(tints)("look.tint (LED colour), electric %d", (electric, shown) => {
    const values = fire({ fuel: { electric } });
    expect(isParamVisible("look.tint", values, rain)).toBe(shown);
  });

  test.each(HOUSINGS)("foley.kettle for housing %s", (housing) => {
    const values = fire({ fire: { housing } });
    const shown = KETTLE.includes(housing);
    expect(isParamVisible("foley.kettle", values, rain)).toBe(shown);
  });

  test.each(HOUSINGS)("foley.night for housing %s", (housing) => {
    for (const kind of [...FIRE_PARAMS.room.kind.values]) {
      const values = fire({ fire: { housing }, room: { kind } });
      const shown = NIGHT.includes(housing) || kind === "outdoors";
      expect(isParamVisible("foley.night", values, rain)).toBe(shown);
    }
  });

  test("room.windowOpen needs a rain layer", () => {
    expect(isParamVisible("room.windowOpen", defaults(), rain)).toBe(true);
    expect(isParamVisible("room.windowOpen", defaults(), noRain)).toBe(false);
    const room = fireTabControls("Room", defaults(), noRain);
    expect(room.map((c): string => c.path)).toEqual(["room.kind", "room.size"]);
  });

  test("ungated parameters are always shown; unknown paths never", () => {
    const values = fire({ fire: { housing: "torch" }, fuel: { electric: 1 } });
    const always = ["fire.intensity", "room.kind", "life.mode", "look.glow"];
    for (const path of always)
      expect(isParamVisible(path, values, noRain)).toBe(true);
    expect(isParamVisible("rain.intensity", values, rain)).toBe(false);
    expect(isParamVisible("fire.nope", values, rain)).toBe(false);
  });

  test("tabs follow the display order and drop empty ones", () => {
    expect(fireTabs(defaults(), rain)).toEqual([
      "Fire",
      "Fuel",
      "Sound",
      "Room",
      "Life",
      "Foley",
      "Look",
    ]);
    const stove = fire({ fire: { housing: "stove" } });
    expect(fireTabs(stove, rain)).toEqual([...FIRE_TABS]);
  });
});
