// Tests for the fire uniform mapping, registry selection and stage choice.
import { expect, test } from "bun:test";
import { FIRE_PRESETS, woodFraction } from "@hold-please/scene";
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
test("gas selects a burner and cools the palette", () => {
  const gas = FIRE_PRESETS["fire/gas-log"].layers[0].params;
  expect(housingFor(gas).flame).toBe("gas");
  expect(fireParams(gas).clear[2]).toBeGreaterThan(fireParams(wood).clear[2]);
});

test("coal and gas particulate track the Look controls", () => {
  const coal = FIRE_PRESETS["fire/coal-grate"].layers[0].params;
  const gas = FIRE_PRESETS["fire/gas-log"].layers[0].params;
  for (const key of ["smoke", "sparks"] as const) {
    const sweep = (params: typeof wood) =>
      [0, 0.5, 1].map(
        (value) =>
          fireParams({ ...params, look: { ...params.look, [key]: value } })[
            key
          ],
      );
    const [coalOff, coalHalf, coalFull] = sweep(coal);
    const [gasOff, gasHalf, gasFull] = sweep(gas);
    expect(coalOff).toBe(0);
    expect(gasOff).toBe(0);
    expect(coalHalf).toBeGreaterThan(0);
    expect(gasHalf).toBeGreaterThan(0);
    expect(coalFull).toBeGreaterThan(coalHalf);
    expect(gasFull).toBeGreaterThan(gasHalf);
    expect(coalFull).toBeGreaterThan(gasFull);
  }
});

test("wood particulate keeps its existing mapping and electric emits none", () => {
  for (const preset of Object.values(FIRE_PRESETS)) {
    const params = preset.layers[0].params;
    const { fuel, look } = params;
    if (fuel.coal || fuel.gas) continue;
    const wood = woodFraction(fuel);
    const mapped = fireParams(params);
    expect(mapped.smoke).toBe(look.smoke * (1 + fuel.moisture) * wood);
    expect(mapped.sparks).toBe(look.sparks * (1 + fuel.resin) * wood);
  }
  const electric = FIRE_PRESETS["fire/electric-flame"].layers[0].params;
  expect(
    fireParams({
      ...electric,
      look: { ...electric.look, smoke: 1, sparks: 1 },
    }),
  ).toMatchObject({ smoke: 0, sparks: 0 });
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
  expect(stageSelection({ fire: {}, rain: null }).kind).toBe("both");
});
