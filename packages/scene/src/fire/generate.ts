// Seeded generation of fire-only scenes.
import { Rng } from "../../../engine/src/dsp/rng";
import { type Mix, MixSchema } from "../mix";
import { FIRE_PARAMS, type FireParams } from "./params";

type Housing = FireParams["fire"]["housing"];

export type FireGenerationHint = { housing?: Housing };

const ROOMS = {
  hearth: "living",
  stove: "cabin",
  wall: "living",
  pit: "outdoors",
  chiminea: "outdoors",
  camp: "outdoors",
  candle: "living",
  torch: "outdoors",
  forge: "hall",
  sauna: "cabin",
} as const satisfies Record<Housing, FireParams["room"]["kind"]>;

const ADJECTIVES = [
  "Amber",
  "Slow Pine",
  "Golden",
  "Quiet",
  "Dusky",
  "Copper",
] as const;
const NAMES = {
  hearth: "Hearth",
  stove: "Stove",
  wall: "Flame",
  pit: "Fire Pit",
  chiminea: "Chiminea",
  camp: "Campfire",
  candle: "Candle",
  torch: "Torch",
  forge: "Forge",
  sauna: "Sauna Stove",
} as const satisfies Record<Housing, string>;

function pick<Value>(rng: Rng, choices: readonly [Value, ...Value[]]): Value {
  return choices[Math.floor(rng.uniform() * choices.length)] ?? choices[0];
}

// Sums of exponential draws produce gamma variates for integer shape parameters.
function gamma(rng: Rng, shape: number): number {
  let total = 0;
  for (let i = 0; i < shape; i++) {
    total -= Math.log1p(-((rng.uint32() + 0.5) / 2 ** 32));
  }
  return total;
}

function beta(rng: Rng, a: number, b: number): number {
  const x = gamma(rng, a);
  return x / (x + gamma(rng, b));
}

export function generateFire(seed: number, hint?: FireGenerationHint): Mix {
  const sceneSeed = seed >>> 0;
  const rng = new Rng(sceneSeed);
  const housing = hint?.housing ?? pick(rng, FIRE_PARAMS.fire.housing.values);
  const species = pick(rng, FIRE_PARAMS.fuel.species.values);
  const size = beta(rng, 2, 3);
  const moisture = beta(rng, 2, 5);
  const gas = gamma(rng, 1);
  const coal = gamma(rng, 1);
  const electric = gamma(rng, 1);
  const total = gamma(rng, 8) + gas + coal + electric;
  const candle = housing === "candle";

  return MixSchema.parse({
    v: 2,
    name: `${pick(rng, ADJECTIVES)} ${NAMES[housing]}`,
    seed: sceneSeed,
    layers: [
      {
        type: "fire",
        params: {
          fire: {
            housing,
            size: candle ? 0 : size,
            intensity: candle ? 0.25 : 0.4 + 0.45 * beta(rng, 2, 2),
            distance: candle ? 0.8 : FIRE_PARAMS.fire.distance.default,
          },
          fuel: {
            species,
            moisture,
            gas: candle ? 1 : gas / total,
            coal: candle ? 0 : coal / total,
            electric: candle ? 0 : electric / total,
          },
          burn: candle ? { crackle: 0, hiss: 0.2 } : {},
          room: { kind: ROOMS[housing] },
        },
      },
    ],
  });
}
