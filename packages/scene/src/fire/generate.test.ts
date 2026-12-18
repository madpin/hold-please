// Tests for deterministic fire generation and audible parameter floors.
import { expect, test } from "bun:test";
import { clampMix, MixSchema, renderCost } from "../mix";
import { woodFraction } from "./derive";
import { generateFire } from "./generate";
import { FIRE_PARAMS, type FireParams } from "./params";

test("1000 seeds are valid, clamp-stable, above audible floors, and cover every housing", () => {
  const seen = new Set<FireParams["fire"]["housing"]>();
  let wood = 0;
  let nonCandleCount = 0;

  for (let seed = 0; seed < 1000; seed++) {
    const mix = generateFire(seed);
    expect(mix.seed).toBe(seed);
    expect(MixSchema.parse(mix)).toEqual(mix);
    expect(clampMix(mix)).toEqual(mix);
    expect(mix.layers).toHaveLength(1);
    expect(renderCost(mix)).toBeGreaterThan(0);
    const [fire] = mix.layers;
    if (fire?.type !== "fire") throw new Error("Expected a fire layer");

    const params = fire.params;
    const { housing, intensity } = params.fire;
    const { roar, hiss } = params.burn;
    seen.add(housing);
    expect(intensity).toBeGreaterThan(0);
    expect(params.life.start).toBe("burning");
    expect(fire.gain).toBe(0);
    if (housing === "candle") {
      expect(params.fire.size).toBe(0);
      expect(params.fuel.gas).toBe(1);
      expect(hiss).toBeGreaterThan(0);
    } else {
      expect(roar).toBeGreaterThan(0);
      expect(hiss).toBeGreaterThan(0);
      wood += woodFraction(params.fuel);
      nonCandleCount++;
    }

    const outdoors = ["camp", "pit", "chiminea", "torch"].includes(housing);
    expect(params.room.kind === "outdoors").toBe(outdoors);
  }

  expect(seen).toEqual(new Set(FIRE_PARAMS.fire.housing.values));
  expect(wood / nonCandleCount).toBeGreaterThan(0.5);
});

test("generation is repeatable with or without a housing hint", () => {
  expect(generateFire(77)).toEqual(generateFire(77));
  expect(generateFire(77).layers).not.toEqual(generateFire(78).layers);
  expect(generateFire(0xffff_ffff)).toEqual(generateFire(0xffff_ffff));
  for (const housing of FIRE_PARAMS.fire.housing.values) {
    const mix = generateFire(77, { housing });
    expect(mix).toEqual(generateFire(77, { housing }));
    expect(clampMix(mix)).toEqual(mix);
    expect(mix.layers[0]).toMatchObject({
      type: "fire",
      params: { fire: { housing } },
    });
  }
});
