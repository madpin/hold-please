import { expect, test } from "bun:test";
import { FIRE_PARAMS, FIRE_PRESETS } from "@hold-please/scene";
import { fireTabControls } from "../groups";
import { FUELS, fuelPreset, selectedFuel } from "./fuelBlend";
import { dampnessVisible } from "./gating";
import { housingStill } from "./housingStills";

test("Dampness follows the last crossed threshold through the dead band", () => {
  expect(dampnessVisible(0.13)).toBe(true);
  let shown = true;
  for (const [wood, expected] of [
    [0.11, true],
    [0.1, false],
    [0.13, false],
    [1 - 0.85, false],
    [0.151, true],
    [0.12, true],
    [0, false],
  ] as const) {
    shown = dampnessVisible(wood, shown);
    expect(shown).toBe(expected);
  }
});

test.each([...FUELS])("a %s preset replaces only the three fuel axes", (id) => {
  const stored = {
    ...FIRE_PRESETS["fire/wood-hearth"].layers[0].params.fuel,
    moisture: 0.73,
  };
  const axes = fuelPreset(id);
  expect(axes).toEqual({
    gas: Number(id === "gas"),
    coal: Number(id === "coal"),
    electric: Number(id === "electric"),
  });
  const selected = { ...stored, ...axes };
  expect(selectedFuel(selected)).toBe(id);
  expect(selected.moisture).toBe(0.73);
  expect(selectedFuel({ ...selected, gas: 0.35 })).toBe(null);
});

test.each([...FIRE_PARAMS.fire.housing.values])(
  "standalone %s still resolves all paint and filter references",
  (id) => {
    const uri = housingStill(id);
    expect(uri.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(housingStill(id)).toBe(uri);
    const svg = decodeURIComponent(uri.slice(uri.indexOf(",") + 1));
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(
      true,
    );
    expect(svg.endsWith("</svg>")).toBe(true);
    for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g))
      expect(svg).toContain(`id="${ref}"`);
  },
);

test("Advanced exposes all owned metadata controls in an applicable scene", () => {
  const fire = FIRE_PRESETS["fire/wood-hearth"].layers[0].params;
  for (const [tab, group] of [
    ["Fire", "fire"],
    ["Fuel", "fuel"],
    ["Room", "room"],
  ] as const) {
    const expected = Object.keys(FIRE_PARAMS[group]).map(
      (key) => `${group}.${key}`,
    );
    const paths = fireTabControls(tab, fire, { rainLayerPresent: true }).map(
      (c): string => c.path,
    );
    expect(paths.sort()).toEqual(expected.sort());
  }
});
