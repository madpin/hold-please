// Named fire and layered presets, plus the combined preset catalog.
import { PRESETS, type PresetId } from "../../presets";
import {
  type AnyScene,
  composeMix,
  type FireLayer,
  liftV1,
  type Mix,
  MixSchema,
} from "../mix";
import type { Scene } from "../model";
import type { FireParams } from "./params";

type FireOverrides = {
  [Group in keyof FireParams]?: Partial<FireParams[Group]>;
};

function firePreset(
  name: string,
  seed: number,
  params: FireOverrides = {},
  gain = 0,
) {
  const {
    layers: [fire],
    ...mix
  } = MixSchema.parse({
    v: 2,
    name,
    seed,
    layers: [{ type: "fire", params, gain }],
  });
  if (fire?.type !== "fire") throw new Error("Expected a fire preset layer");
  return { ...mix, layers: [fire] as [FireLayer] };
}

export const FIRE_PRESETS = {
  "fire/wood-hearth": firePreset("Wood hearth (hero)", 101, {
    fire: { distance: 1.7 },
  }),
  "fire/wood-stove": firePreset("Wood stove", 102, {
    fire: { housing: "stove", distance: 1.65 },
    fuel: { species: "oak" },
    stove: { door: 0.4, iron: 0.6 },
    room: { kind: "cabin" },
  }),
  "fire/stove-open": firePreset("Stove, door open", 103, {
    fire: { housing: "stove" },
    stove: { air: 0.6 },
  }),
  "fire/gas-log": firePreset("Gas log", 104, {
    fire: { housing: "wall" },
    fuel: { gas: 1, moisture: 0 },
    burn: { crackle: 0.1, hiss: 0.5, roar: 0.4 },
    life: { mode: "steady" },
  }),
  "fire/coal-grate": firePreset("Coal fire", 105, {
    fire: { intensity: 0.55 },
    fuel: { coal: 0.9, gas: 0.1 },
    burn: { crackle: 0.5, roar: 0.5 },
  }),
  "fire/electric-flame": firePreset("Electric flame", 106, {
    fire: { housing: "wall", intensity: 0.5 },
    fuel: { electric: 1 },
    look: { tint: "amber" },
  }),
  "fire/campfire": firePreset("Campfire", 107, {
    fire: { housing: "camp", size: 0.45, distance: 1.75 },
    fuel: { moisture: 0.3 },
    foley: { night: 0.5 },
    room: { kind: "outdoors" },
  }),
  "fire/bonfire": firePreset("Bonfire", 108, {
    fire: { housing: "camp", size: 0.85, intensity: 0.9, distance: 2.5 },
    fuel: { species: "pine" },
    burn: { pop: 0.7, roar: 0.8 },
    room: { kind: "outdoors" },
  }),
  "fire/fire-pit": firePreset("Fire pit", 109, {
    fire: { housing: "pit", size: 0.4, distance: 1.7 },
    fuel: { species: "oak" },
    room: { kind: "outdoors" },
    foley: { night: 0.4 },
  }),
  "fire/chiminea": firePreset("Chiminea", 110, {
    fire: { housing: "chiminea", size: 0.3, distance: 1.4 },
    flue: { draft: 0.5 },
    room: { kind: "outdoors" },
  }),
  "fire/candle": firePreset(
    "Candle",
    111,
    {
      fire: { housing: "candle", size: 0, intensity: 0.55, distance: 0.8 },
      fuel: { gas: 1 },
      burn: { crackle: 0, hiss: 0.6 },
    },
    5,
  ),
  "fire/torch": firePreset(
    "Torch",
    112,
    {
      fire: { housing: "torch", size: 0.25, distance: 1.8 },
      fuel: { species: "pine", resin: 0.8 },
      burn: { flicker: 0.9, roar: 1 },
      room: { kind: "outdoors" },
    },
    -2.5,
  ),
  "fire/forge": firePreset("Forge", 113, {
    fire: { housing: "forge" },
    fuel: { coal: 0.7 },
    stove: { air: 0.9, iron: 0.9 },
    flue: { draft: 0.8 },
    room: { kind: "hall" },
  }),
  "fire/sauna-stove": firePreset("Sauna stove", 114, {
    fire: { housing: "sauna", distance: 2 },
    fuel: { species: "birch" },
    stove: { door: 0.6, iron: 0.8 },
    burn: { hiss: 0.5 },
    room: { kind: "cabin" },
  }),
  "fire/leaf-pile": firePreset("Burning leaves", 115, {
    fire: { housing: "camp", distance: 1 },
    fuel: { species: "birch", moisture: 0.8 },
    burn: { crackle: 0.9, hiss: 0.8 },
    look: { smoke: 0.8 },
    room: { kind: "outdoors" },
  }),
  "fire/embers": firePreset("Last embers", 116, {
    fire: { intensity: 0.3, distance: 1 },
    burn: { roar: 0.8 },
    fuel: { species: "oak" },
    life: { start: "embers", logs: 0, mode: "steady" },
  }),
  "fire/yule-log": firePreset(
    "Yule log",
    117,
    {
      fire: { size: 0.6 },
      fuel: { species: "oak", logSize: 32 },
      life: { arcMin: 60 },
      room: { kind: "hall" },
      foley: { clock: 0.4 },
    },
    0.15,
  ),
} satisfies Record<string, Mix>;

export type FirePresetId = keyof typeof FIRE_PRESETS;

function mixPreset(
  name: string,
  rain: Scene,
  fire: FireLayer,
  rainGain = 0,
): Mix {
  return MixSchema.parse(
    composeMix(
      { ...rain, name },
      {
        rain: { gain: rainGain, mute: false, solo: false },
        fire,
      },
    ),
  );
}

const windowStorm = PRESETS["window-storm"];
const distantStorm = PRESETS["distant-thunderstorm"];
const tinRoof = PRESETS["tin-roof-night"];
const drizzle = PRESETS["drizzle-leaves"];
const [woodHearth] = FIRE_PRESETS["fire/wood-hearth"].layers;

export const MIX_PRESETS = {
  "mix/hearth-rain": mixPreset(
    "Hearth and rain (hero mix)",
    windowStorm,
    woodHearth,
    -5,
  ),
  "mix/cabin-storm": mixPreset(
    "Cabin in a storm",
    {
      ...distantStorm,
      env: { ...distantStorm.env, listener: "indoors" },
      wind: { ...distantStorm.wind, speed: 0.45 },
      thunder: { ...distantStorm.thunder, distance: 4 },
    },
    FIRE_PRESETS["fire/wood-stove"].layers[0],
  ),
  "mix/hall-thunder": mixPreset(
    "Stone hall in a thunderstorm",
    { ...tinRoof, env: { ...tinRoof.env, listener: "indoors" } },
    { ...FIRE_PRESETS["fire/yule-log"].layers[0], gain: 0 },
  ),
  "mix/campfire-drizzle": mixPreset(
    "Campfire in the drizzle",
    drizzle,
    FIRE_PRESETS["fire/campfire"].layers[0],
    -8,
  ),
  "mix/sleepy-embers": mixPreset(
    "Sleepy embers",
    {
      ...drizzle,
      rain: { ...drizzle.rain, intensity: 0.45 },
      wind: { ...drizzle.wind, speed: 0 },
      env: { ...drizzle.env, listener: "indoors" },
    },
    {
      ...woodHearth,
      params: {
        ...woodHearth.params,
        fire: { ...woodHearth.params.fire, distance: 2.5 },
        life: { ...woodHearth.params.life, mode: "sleep" },
        foley: { ...woodHearth.params.foley, purr: 0.3 },
      },
    },
    -14,
  ),
} satisfies Record<string, Mix>;

export type MixPresetId = keyof typeof MIX_PRESETS;

type ListedPreset =
  | { id: PresetId; kind: "rain"; scene: Scene }
  | { id: FirePresetId; kind: "fire"; scene: Mix }
  | { id: MixPresetId; kind: "mix"; scene: Mix };

function withMetadata<Preset extends ListedPreset>(preset: Preset) {
  const scene: AnyScene = preset.scene;
  return {
    ...preset,
    name: scene.name,
    layers: (scene.v === 1 ? liftV1(scene) : scene).layers.map(
      ({ type }) => type,
    ),
  };
}

export function listPresets() {
  return [
    ...Object.entries(PRESETS).map(([id, scene]) =>
      withMetadata({ id: id as PresetId, kind: "rain", scene }),
    ),
    ...Object.entries(FIRE_PRESETS).map(([id, scene]) =>
      withMetadata({ id: id as FirePresetId, kind: "fire", scene }),
    ),
    ...Object.entries(MIX_PRESETS).map(([id, scene]) =>
      withMetadata({ id: id as MixPresetId, kind: "mix", scene }),
    ),
  ];
}
