// Spoken preset names across supported locales.
import {
  FIRE_PRESETS,
  type FirePresetId,
  MIX_PRESETS,
  type Mix,
  type MixPresetId,
} from "@hold-please/scene";

export const names = {
  "drizzle-leaves": [
    "drizzle on leaves",
    "leaves",
    "drizzle",
    "garoa nas folhas",
    "folhas",
    "garoa",
  ],
  "tin-roof-night": [
    "tin roof at night",
    "tin roof",
    "rain on a tin roof",
    "telhado de zinco",
    "chuva no telhado",
    "telhado",
  ],
  "window-storm": ["window storm", "window", "tempestade na janela", "janela"],
  "distant-thunderstorm": [
    "distant thunderstorm",
    "thunderstorm",
    "storm",
    "trovoada distante",
    "trovoada",
    "tempestade",
  ],
  "tent-downpour": ["tent downpour", "tent", "chuva na barraca", "barraca"],
  "car-rain": ["rain in the car", "car", "chuva no carro", "carro"],
  "forest-after-rain": [
    "forest after rain",
    "forest",
    "floresta depois da chuva",
    "floresta",
  ],
  "city-street-night": [
    "city street at night",
    "city",
    "rua à noite",
    "cidade",
  ],
  "porch-summer-storm": [
    "summer porch storm",
    "porch",
    "chuva de verão na varanda",
    "varanda",
  ],
} as const;

export type FireNameKey = FirePresetId | MixPresetId;
type Spoken = { en: readonly string[]; pt: readonly string[] };

// The first name of each list is the slot value; the others are synonyms.
export const fireNames = {
  "fire/wood-hearth": {
    en: [
      "wood hearth",
      "fireplace",
      "a fireplace",
      "log fire",
      "crackling log fire",
      "crackling fire",
    ],
    pt: ["lareira a lenha", "lareira", "fogo de lareira", "fogo crepitante"],
  },
  "fire/wood-stove": {
    en: ["wood stove", "stove", "cast iron stove"],
    pt: ["fogão a lenha", "salamandra", "fogão de ferro"],
  },
  "fire/stove-open": {
    en: ["stove with the door open", "open stove"],
    pt: ["fogão a lenha aberto", "salamandra aberta"],
  },
  "fire/gas-log": {
    en: ["gas fire", "gas log", "gas fireplace"],
    pt: ["lareira a gás", "fogo a gás"],
  },
  "fire/coal-grate": {
    en: ["coal fire", "coal", "coal grate"],
    pt: ["fogo de carvão", "carvão"],
  },
  "fire/electric-flame": {
    en: ["electric fire", "electric fireplace", "electric flame"],
    pt: ["lareira elétrica", "chama elétrica"],
  },
  "fire/campfire": {
    en: ["campfire", "cozy campfire", "camp fire"],
    pt: ["fogueira", "fogueira aconchegante", "fogo de acampamento"],
  },
  "fire/bonfire": {
    en: ["bonfire", "big bonfire"],
    pt: ["fogueira grande", "fogueirão"],
  },
  "fire/fire-pit": {
    en: ["fire pit", "backyard fire pit"],
    pt: ["braseiro", "fogo no quintal"],
  },
  "fire/chiminea": {
    en: ["chiminea", "patio fire"],
    pt: ["chiminé", "lareira de jardim"],
  },
  "fire/candle": {
    en: ["candle", "a candle", "candle flame"],
    pt: ["vela", "chama de vela"],
  },
  "fire/torch": {
    en: ["torch", "burning torch"],
    pt: ["tocha", "tocha acesa"],
  },
  "fire/forge": {
    en: ["forge", "blacksmith forge"],
    pt: ["forja", "forja de ferreiro"],
  },
  "fire/sauna-stove": {
    en: ["sauna stove", "sauna"],
    pt: ["fogão de sauna", "sauna"],
  },
  "fire/leaf-pile": {
    en: ["burning leaves", "leaf fire"],
    pt: ["folhas queimando", "fogo de folhas"],
  },
  "fire/embers": {
    en: ["last embers", "embers", "glowing embers"],
    pt: ["últimas brasas", "brasas"],
  },
  "fire/yule-log": {
    en: ["yule log", "christmas fire"],
    pt: ["tronco de natal", "lareira de natal"],
  },
  "mix/hearth-rain": {
    en: ["hearth and rain", "fireplace and rain", "fireplace with rain"],
    pt: ["lareira e chuva", "lareira com chuva", "fogo e chuva"],
  },
  "mix/cabin-storm": {
    en: ["cabin in a storm", "wood stove with rain", "cabin storm"],
    pt: [
      "fogão a lenha com chuva",
      "cabana na tempestade",
      "salamandra com chuva",
    ],
  },
  "mix/hall-thunder": {
    en: ["stone hall thunderstorm", "hall thunder", "fire and thunder"],
    pt: ["salão de pedra com trovoada", "fogo e trovão"],
  },
  "mix/campfire-drizzle": {
    en: [
      "campfire in the drizzle",
      "campfire with rain",
      "campfire and drizzle",
    ],
    pt: ["fogueira na garoa", "fogueira com chuva"],
  },
  "mix/sleepy-embers": {
    en: ["sleepy embers", "embers and rain", "sleep fire"],
    pt: ["brasas sonolentas", "brasas e chuva"],
  },
} as const satisfies Record<FireNameKey, Spoken>;

export const fireScenes: Record<FireNameKey, Mix> = {
  ...FIRE_PRESETS,
  ...MIX_PRESETS,
};
export const fireKeys = Object.keys(fireNames) as FireNameKey[];
export const fireSlotId = (key: FireNameKey) => key.replace("/", "-");
