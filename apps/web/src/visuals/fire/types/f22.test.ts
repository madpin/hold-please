import { describe, expect, test } from "bun:test";
import { FIRE_PRESETS } from "@hold-please/scene";
import { fireParams } from "../params";
import { housingFor, rooms } from "../registry";
import cabin, { stoveDoor } from "../rooms/cabin";
import coal from "./coal";
import gas from "./gas";
import stove from "./stove";

describe("F22 compositions", () => {
  test("frozen presets select the intended housing and its room factory", () => {
    const presets = [
      ["fire/wood-stove", stove],
      ["fire/stove-open", stove],
      ["fire/gas-log", gas],
      ["fire/coal-grate", coal],
    ] as const;
    for (const [id, housing] of presets) {
      expect(housingFor(FIRE_PRESETS[id].layers[0].params)).toBe(housing);
      expect(housing.passes).toEqual(["room", "fire-composite"]);
      expect(typeof housing.factories.room).toBe("function");
      expect(typeof housing.factories["fire-composite"]).toBe("function");
    }
    expect(
      new Set(presets.map(([, housing]) => housing.factories.room)).size,
    ).toBe(3);
    const { params } = FIRE_PRESETS["fire/wood-stove"].layers[0];
    expect(rooms[params.room.kind]).toBe(cabin);
    expect(typeof rooms.cabin.create).toBe("function");
  });

  test("stove door tracks the frozen parameter through enclosure", () => {
    const { params } = FIRE_PRESETS["fire/wood-stove"].layers[0];
    for (const door of [0, 0.4, 1]) {
      const uniforms = fireParams({
        ...params,
        stove: { ...params.stove, door },
      });
      expect(stoveDoor(uniforms.enclosure)).toBeCloseTo(door);
    }
  });
});
