// Named scenes with fixed seeds and versioned settings.
import { type Scene, SceneSchema } from "../src/model";

export const PRESETS = {
  "drizzle-leaves": SceneSchema.parse({
    name: "Drizzle on Leaves",
    visual: { timeOfDay: 13 },
    seed: 1,
    rain: { intensity: 0.2 },
    surfaces: { plants: 0.8, water: 0.2 },
    thunder: { rate: 0 },
    wind: { speed: 0.1 },
  }),
  "tin-roof-night": SceneSchema.parse({
    name: "Tin Roof at Night",
    seed: 2,
    rain: { intensity: 0.55 },
    surfaces: { metal: 0.9, gutter: 0.3 },
    thunder: { distance: 3, rate: 0.5 },
  }),
  "window-storm": SceneSchema.parse({
    name: "Window Storm",
    visual: { timeOfDay: 20 },
    seed: 3,
    env: { listener: "indoors" },
    surfaces: { window: 0.9 },
    rain: { intensity: 0.65 },
    thunder: { distance: 2, spread: 1.6, rate: 1.5 },
    director: { evolution: "building" },
  }),
  "distant-thunderstorm": SceneSchema.parse({
    name: "Distant Thunderstorm",
    visual: { timeOfDay: 18.5 },
    seed: 4,
    rain: { distance: 0.8 },
    thunder: {
      distance: 8,
      spread: 1.2,
      delayMode: "compressed",
      roll: 0.9,
    },
    director: { evolution: "passing" },
  }),
  "tent-downpour": SceneSchema.parse({
    name: "Tent Downpour",
    seed: 5,
    env: { listener: "tent" },
    surfaces: { canvas: 0.9 },
    rain: { intensity: 0.9 },
    wind: { speed: 0.5 },
  }),
  "car-rain": SceneSchema.parse({
    name: "Rain in the Car",
    seed: 6,
    env: { listener: "car" },
    surfaces: { window: 0.6 },
    rain: { intensity: 0.5 },
    wind: { speed: 0.1 },
  }),
  "forest-after-rain": SceneSchema.parse({
    name: "Forest After Rain",
    visual: { timeOfDay: 8.5 },
    seed: 7,
    rain: { intensity: 0.15, dropSize: 1.8, closeness: 0.9 },
    surfaces: { plants: 1, water: 0.4 },
    thunder: { rate: 0 },
  }),
  "city-street-night": SceneSchema.parse({
    name: "City Street at Night",
    seed: 8,
    surfaces: { asphalt: 0.8, water: 0.3 },
    env: { space: "street" },
    rain: { distance: 0.4 },
  }),
  "porch-summer-storm": SceneSchema.parse({
    name: "Porch Summer Storm",
    seed: 9,
    env: { listener: "porch" },
    surfaces: { wood: 0.5, plants: 0.4 },
    thunder: { distance: 1.5 },
    director: { evolution: "building" },
  }),
} satisfies Record<string, Scene>;

export type PresetId = keyof typeof PRESETS;

export function getPreset(id: string): Scene | undefined {
  return Object.hasOwn(PRESETS, id) ? PRESETS[id as PresetId] : undefined;
}
