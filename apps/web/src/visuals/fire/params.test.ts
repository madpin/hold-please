// Tests for the fire uniform mapping, registry selection and stage choice.
import { expect, test } from "bun:test";
import { FIRE_PRESETS } from "@hold-please/scene";
import { fireParams } from "./params";
import { housingFor, rooms, stageSelection } from "./registry";

const wood = FIRE_PRESETS["fire/wood-hearth"].layers[0].params;
test("wood diameter, zoom and combustion track scene controls", () => {
  const a = fireParams({ ...wood, fire: { ...wood.fire, distance: 2.5 } });
  const b = fireParams({
    ...wood,
    fire: { ...wood.fire, size: 1, intensity: 1, distance: 8 },
  });
  expect(b.diameter).toBe(3);
  expect(b.flickerHz).toBeLessThan(a.flickerHz);
  expect(b.projection).toBeLessThan(a.projection);
  expect(a.projection).toBe(1);
  expect(b.clear[0]).toBeGreaterThan(a.clear[0]);
});
test("gas selects a burner, cools the palette and suppresses particulate", () => {
  const gas = FIRE_PRESETS["fire/gas-log"].layers[0].params;
  expect(housingFor(gas).flame).toBe("gas");
  expect(fireParams(gas).clear[2]).toBeGreaterThan(fireParams(wood).clear[2]);
  expect(fireParams(gas).sparks).toBe(0);
  expect(fireParams(gas).smoke).toBe(0);
});
test("director curves interpolate and hold endpoints", () => {
  const curves = {
    burn: [
      [10, 0],
      [20, 1],
    ] as [number, number][],
  };
  expect([0, 15, 30].map((t) => fireParams(wood, curves, t).burn)).toEqual([
    0, 0.5, 1,
  ]);
});
test("every preset selects a housing and room", () => {
  for (const preset of Object.values(FIRE_PRESETS)) {
    const p = preset.layers[0].params;
    expect(housingFor(p).passes).toContain("room");
    expect(rooms[p.room.kind]).toBeDefined();
  }
});
test("rain, fire and window selection", () => {
  expect(stageSelection({ params: {} }).kind).toBe("rain");
  expect(stageSelection({ fire: {} }).kind).toBe("fire");
  expect(stageSelection({ fire: {}, rain: {} }).kind).toBe("both");
});
