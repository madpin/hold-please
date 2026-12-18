// Acoustic quantities shared with the scene model and checked by parity tests.
import type { FireParams } from "../../../scene/src";

type Housing = FireParams["fire"]["housing"];

type FuelBlend = Pick<FireParams["fuel"], "gas" | "coal" | "electric">;

type HousingAcoustics = {
  enclosure: number;
  metal: number;
  hollowHz: readonly [number, number] | null;
  hasFlue: boolean;
};

export const HOUSINGS = {
  hearth: { enclosure: 0.4, metal: 0, hollowHz: null, hasFlue: true },
  stove: { enclosure: 0.6, metal: 0.7, hollowHz: null, hasFlue: true },
  wall: { enclosure: 0.5, metal: 0, hollowHz: null, hasFlue: false },
  pit: { enclosure: 0.1, metal: 0.2, hollowHz: null, hasFlue: false },
  chiminea: { enclosure: 0.2, metal: 0.4, hollowHz: [60, 150], hasFlue: true },
  camp: { enclosure: 0, metal: 0, hollowHz: null, hasFlue: false },
  candle: { enclosure: 0.3, metal: 0, hollowHz: null, hasFlue: false },
  torch: { enclosure: 0, metal: 0, hollowHz: null, hasFlue: false },
  forge: { enclosure: 0.5, metal: 0.9, hollowHz: null, hasFlue: true },
  sauna: { enclosure: 0.9, metal: 0.8, hollowHz: null, hasFlue: true },
} as const satisfies Record<Housing, HousingAcoustics>;

export function fireDiameter(size: number): number {
  return 0.1 * 30 ** size;
}

function fuelSum({ gas, coal, electric }: FuelBlend): number {
  return gas + coal + electric;
}

export function woodFraction(fuel: FuelBlend): number {
  return 1 - fuelSum(fuel);
}

export function housingEnclosure(
  housing: Housing,
  door: number,
): HousingAcoustics {
  const acoustics = HOUSINGS[housing];
  if (housing !== "stove") return acoustics;
  const closed = 1 - door;
  return {
    ...acoustics,
    enclosure: acoustics.enclosure + 0.4 * closed,
    metal: acoustics.metal + 0.3 * closed,
  };
}

export function flickerHz(size: number): number {
  return 1.5 / Math.sqrt(fireDiameter(size));
}

export function fireDb(distance: number): number {
  return Math.max(-20, Math.min(8, -17 * Math.log10(distance / 2.5)));
}
