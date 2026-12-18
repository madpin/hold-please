// Fire quantities, housing and species constants, and parameter applicability.
import type { FireParams } from "./params";
import { FIRE_PRESETS, type FirePresetId } from "./presets";

type Housing = FireParams["fire"]["housing"];
type Species = FireParams["fuel"]["species"];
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

// [E] Wood crackle estimates from §3.3.
export const SPECIES = {
  mixed: { rate: 1, tailShift: 0, popCenterKHz: 3.5, clusterProbability: 0.25 },
  pine: {
    rate: 1.5,
    tailShift: -0.2,
    popCenterKHz: [3, 6],
    clusterProbability: 0.35,
    notes: "Occasional spit hiss, sootier",
  },
  cedar: {
    rate: 1.3,
    tailShift: -0.1,
    popCenterKHz: [3, 5],
    clusterProbability: 0.3,
    notes: "Aromatic spit, yellow-orange",
  },
  oak: {
    rate: 0.5,
    tailShift: 0.1,
    popCenterKHz: 2.5,
    bodyMultiplier: 0.8,
    clusterProbability: 0.15,
    notes: "Low steady roar, long burn, deep orange coals",
  },
  birch: {
    rate: 1.4,
    tailShift: 0.2,
    popCenterKHz: [3, 7],
    clusterProbability: 0.25,
    notes: "Small amplitude, bark-curl hiss, white bark",
  },
  fruit: {
    rate: 0.6,
    tailShift: 0.1,
    popCenterKHz: [2.5, 4],
    clusterProbability: 0.15,
    notes: "Sweet, soft pops, pinker embers",
  },
} as const satisfies Record<
  Species,
  {
    rate: number;
    tailShift: number;
    popCenterKHz: number | readonly [number, number];
    clusterProbability: number;
    bodyMultiplier?: number;
    notes?: string;
  }
>;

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

export function moistureContentPercent(moisture: number): number {
  return 10 + 40 * moisture;
}

function presetDistance(a: FireParams, b: FireParams): number {
  return (
    (a.fire.housing === b.fire.housing ? 0 : 8) +
    2 *
      ((a.fuel.gas - b.fuel.gas) ** 2 +
        (a.fuel.coal - b.fuel.coal) ** 2 +
        (a.fuel.electric - b.fuel.electric) ** 2) +
    (a.fire.size - b.fire.size) ** 2 +
    (a.fuel.moisture - b.fuel.moisture) ** 2 +
    (a.fire.intensity - b.fire.intensity) ** 2
  );
}

const presetIds = Object.keys(FIRE_PRESETS) as FirePresetId[];

function distanceTo(params: FireParams, id: FirePresetId): number {
  return presetDistance(params, FIRE_PRESETS[id].layers[0].params);
}

export function nearestPreset(params: FireParams): FirePresetId {
  let nearest: FirePresetId = "fire/wood-hearth";
  let best = distanceTo(params, nearest);
  for (const id of presetIds) {
    const distance = distanceTo(params, id);
    if (distance < best) {
      nearest = id;
      best = distance;
    }
  }
  return nearest;
}

const PRESET_SWITCH_MARGIN = 0.02;

export function nearestPresetStable(
  params: FireParams,
  previousId?: FirePresetId | null,
): FirePresetId {
  const nearest = nearestPreset(params);
  if (!previousId || !Object.hasOwn(FIRE_PRESETS, previousId)) return nearest;
  return distanceTo(params, nearest) + PRESET_SWITCH_MARGIN <
    distanceTo(params, previousId)
    ? nearest
    : previousId;
}

const STOVE_HOUSINGS = new Set<Housing>([
  "stove",
  "sauna",
  "forge",
  "chiminea",
]);
const KETTLE_HOUSINGS = new Set<Housing>(["hearth", "stove", "sauna"]);
const NIGHT_HOUSINGS = new Set<Housing>(["camp", "pit", "chiminea"]);
const WOOD_PATHS = new Set([
  "fuel.logSize",
  "fuel.species",
  "fuel.resin",
  "fuel.moisture",
  "burn.crackle",
  "burn.pop",
]);

export function isParamApplicable(
  path: string,
  params: FireParams,
  { hasRain }: { hasRain: boolean },
): boolean {
  const { housing } = params.fire;
  if (path === "stove.door") return housing === "stove";
  if (path.startsWith("stove.")) return STOVE_HOUSINGS.has(housing);
  if (path.startsWith("flue.")) return HOUSINGS[housing].hasFlue;
  if (WOOD_PATHS.has(path)) return fuelSum(params.fuel) < 0.9;
  if (path === "look.tint") return params.fuel.electric > 0.1;
  if (path === "foley.kettle") return KETTLE_HOUSINGS.has(housing);
  if (path === "foley.night")
    return NIGHT_HOUSINGS.has(housing) || params.room.kind === "outdoors";
  if (path === "room.windowOpen") return hasRain;
  return true;
}
