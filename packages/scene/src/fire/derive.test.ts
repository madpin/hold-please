// Tests for fire quantities, preset matching, and control visibility.
import { expect, test } from "bun:test";
import {
  fireDb,
  fireDiameter,
  flickerHz,
  HOUSINGS,
  housingEnclosure,
  isParamApplicable,
  moistureContentPercent,
  nearestPreset,
  nearestPresetStable,
  SPECIES,
  woodFraction,
} from "./derive";
import { FIRE_PARAMS } from "./params";
import { FIRE_PRESETS } from "./presets";

test("derives fire diameter, flicker rate, distance gain, and moisture", () => {
  expect(fireDiameter(0)).toBeCloseTo(0.1);
  expect(fireDiameter(0.5)).toBeCloseTo(0.5477225575);
  expect(fireDiameter(1)).toBeCloseTo(3);
  expect(flickerHz(0)).toBeCloseTo(4.74341649);
  expect(flickerHz(1)).toBeCloseTo(0.8660254);
  expect(fireDb(1)).toBeCloseTo(6.765);
  expect(fireDb(2.5)).toBeCloseTo(0);
  expect(fireDb(5)).toBeCloseTo(-5.1175);
  expect(fireDb(10)).toBeCloseTo(-10.235);
  expect(fireDb(0.3)).toBe(8);
  expect(fireDb(100)).toBe(-20);
  expect([0, 0.15, 1].map(moistureContentPercent)).toEqual([10, 16, 50]);
  expect(woodFraction({ gas: 0.1, coal: 0.2, electric: 0.3 })).toBeCloseTo(0.4);
  expect(woodFraction({ gas: 0.1, coal: 0.9, electric: 0 })).toBe(0);
});

test("interpolates stove acoustics and keeps other housing rows fixed", () => {
  expect(Object.keys(HOUSINGS)).toEqual([...FIRE_PARAMS.fire.housing.values]);
  expect(housingEnclosure("stove", 0)).toEqual({
    enclosure: 1,
    metal: 1,
    hollowHz: null,
    hasFlue: true,
  });
  expect(housingEnclosure("stove", 0.5)).toMatchObject({
    enclosure: 0.8,
    metal: 0.85,
  });
  expect(housingEnclosure("stove", 1)).toEqual(HOUSINGS.stove);
  expect(housingEnclosure("chiminea", 0)).toEqual({
    enclosure: 0.2,
    metal: 0.4,
    hollowHz: [60, 150],
    hasFlue: true,
  });
  expect(housingEnclosure("sauna", 0.4)).toEqual(HOUSINGS.sauna);
  expect(housingEnclosure("camp", 0.5)).toEqual(HOUSINGS.camp);
});

test("carries the estimated species values and frequency ranges", () => {
  expect(Object.keys(SPECIES)).toEqual([
    "mixed",
    "pine",
    "cedar",
    "oak",
    "birch",
    "fruit",
  ]);
  expect(
    Object.values(SPECIES).map(
      ({ rate, tailShift, popCenterKHz, clusterProbability }) => [
        rate,
        tailShift,
        popCenterKHz,
        clusterProbability,
      ],
    ),
  ).toEqual([
    [1, 0, 3.5, 0.25],
    [1.5, -0.2, [3, 6], 0.35],
    [1.3, -0.1, [3, 5], 0.3],
    [0.5, 0.1, 2.5, 0.15],
    [1.4, 0.2, [3, 7], 0.25],
    [0.6, 0.1, [2.5, 4], 0.15],
  ]);
  expect(SPECIES.oak.bodyMultiplier).toBe(0.8);
});

test("matches presets by axes and keeps the previous label near a boundary", () => {
  const hearth = FIRE_PRESETS["fire/wood-hearth"].layers[0].params;
  const yule = FIRE_PRESETS["fire/yule-log"].layers[0].params;
  expect(nearestPreset(hearth)).toBe("fire/wood-hearth");
  expect(nearestPreset(FIRE_PRESETS["fire/bonfire"].layers[0].params)).toBe(
    "fire/bonfire",
  );
  expect(nearestPreset(FIRE_PRESETS["fire/gas-log"].layers[0].params)).toBe(
    "fire/gas-log",
  );
  expect(
    nearestPreset(FIRE_PRESETS["fire/electric-flame"].layers[0].params),
  ).toBe("fire/electric-flame");
  const nearBoundary = { ...hearth, fire: { ...hearth.fire, size: 0.51 } };
  expect(nearestPreset(nearBoundary)).toBe("fire/yule-log");
  expect(nearestPresetStable(nearBoundary)).toBe("fire/yule-log");
  expect(nearestPresetStable(nearBoundary, "fire/wood-hearth")).toBe(
    "fire/wood-hearth",
  );
  expect(nearestPresetStable(yule, "fire/wood-hearth")).toBe("fire/yule-log");
});

test("gates stove, flue, kettle, and night controls by housing and room", () => {
  const base = FIRE_PRESETS["fire/wood-hearth"].layers[0].params;
  for (const housing of FIRE_PARAMS.fire.housing.values) {
    const params = { ...base, fire: { ...base.fire, housing } };
    const allows = (path: string) =>
      isParamApplicable(path, params, { hasRain: false });
    expect(allows("stove.door")).toBe(housing === "stove");
    for (const path of ["stove.iron", "stove.air"]) {
      expect(allows(path)).toBe(
        ["stove", "sauna", "forge", "chiminea"].includes(housing),
      );
    }
    for (const path of ["flue.draft", "flue.moan", "flue.length"]) {
      expect(allows(path)).toBe(
        ["hearth", "stove", "chiminea", "forge", "sauna"].includes(housing),
      );
    }
    expect(allows("foley.kettle")).toBe(
      ["hearth", "stove", "sauna"].includes(housing),
    );
    expect(allows("foley.night")).toBe(
      ["camp", "pit", "chiminea"].includes(housing),
    );
    expect(
      isParamApplicable(
        "foley.night",
        { ...params, room: { ...params.room, kind: "outdoors" } },
        { hasRain: false },
      ),
    ).toBe(true);
  }
});

test("gates wood controls, LED tint, and the window at their thresholds", () => {
  const base = FIRE_PRESETS["fire/wood-hearth"].layers[0].params;
  const withFuel = (path: string, gas: number, electric: number) =>
    isParamApplicable(
      path,
      { ...base, fuel: { ...base.fuel, gas, electric } },
      { hasRain: false },
    );

  for (const path of [
    "fuel.logSize",
    "fuel.species",
    "fuel.resin",
    "fuel.moisture",
    "burn.crackle",
    "burn.pop",
  ]) {
    expect(withFuel(path, 0.89, 0)).toBe(true);
    expect(withFuel(path, 0.9, 0)).toBe(false);
    expect(withFuel(path, 1, 0)).toBe(false);
  }
  expect(withFuel("look.tint", 0, 0.1)).toBe(false);
  expect(withFuel("look.tint", 0, 0.11)).toBe(true);
  expect(withFuel("fuel.electric", 0, 0)).toBe(true);
  expect(isParamApplicable("room.windowOpen", base, { hasRain: false })).toBe(
    false,
  );
  expect(isParamApplicable("room.windowOpen", base, { hasRain: true })).toBe(
    true,
  );
  expect(isParamApplicable("fire.intensity", base, { hasRain: false })).toBe(
    true,
  );
});
