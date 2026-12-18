// Tests for preset identities, scene validity, and layer composition.
import { expect, test } from "bun:test";
import { PRESETS } from "../../presets";
import { clampMix, liftV1, MixSchema } from "../mix";
import { SceneSchema } from "../model";
import { woodFraction } from "./derive";
import { FIRE_PRESETS, listPresets, MIX_PRESETS } from "./presets";

test("pins the fire and mix preset IDs, names, and fire seeds", () => {
  expect(
    Object.entries(FIRE_PRESETS).map(([id, { name, seed }]) => [
      id,
      name,
      seed,
    ]),
  ).toEqual([
    ["fire/wood-hearth", "Wood hearth (hero)", 101],
    ["fire/wood-stove", "Wood stove", 102],
    ["fire/stove-open", "Stove, door open", 103],
    ["fire/gas-log", "Gas log", 104],
    ["fire/coal-grate", "Coal fire", 105],
    ["fire/electric-flame", "Electric flame", 106],
    ["fire/campfire", "Campfire", 107],
    ["fire/bonfire", "Bonfire", 108],
    ["fire/fire-pit", "Fire pit", 109],
    ["fire/chiminea", "Chiminea", 110],
    ["fire/candle", "Candle", 111],
    ["fire/torch", "Torch", 112],
    ["fire/forge", "Forge", 113],
    ["fire/sauna-stove", "Sauna stove", 114],
    ["fire/leaf-pile", "Burning leaves", 115],
    ["fire/embers", "Last embers", 116],
    ["fire/yule-log", "Yule log", 117],
  ]);
  expect(
    Object.entries(MIX_PRESETS).map(([id, { name }]) => [id, name]),
  ).toEqual([
    ["mix/hearth-rain", "Hearth and rain (hero mix)"],
    ["mix/cabin-storm", "Cabin in a storm"],
    ["mix/hall-thunder", "Stone hall in a thunderstorm"],
    ["mix/campfire-drizzle", "Campfire in the drizzle"],
    ["mix/sleepy-embers", "Sleepy embers"],
  ]);
});

test("lists 31 unique presets with the correct scene and layer kinds", () => {
  const list = listPresets();
  expect(list).toHaveLength(31);
  expect(new Set(list.map(({ id }) => id)).size).toBe(31);
  expect(
    list.filter(({ kind }) => kind === "rain").map(({ id }): string => id),
  ).toEqual(Object.keys(PRESETS));
  expect(
    list.filter(({ kind }) => kind === "fire").map(({ id }): string => id),
  ).toEqual(Object.keys(FIRE_PRESETS));
  expect(
    list.filter(({ kind }) => kind === "mix").map(({ id }): string => id),
  ).toEqual(Object.keys(MIX_PRESETS));
  for (const preset of list) {
    expect(preset.name).toBe(preset.scene.name);
    switch (preset.kind) {
      case "rain":
        expect(preset.id).not.toContain("/");
        expect(preset.layers).toEqual(["rain"]);
        expect(SceneSchema.parse(preset.scene)).toEqual(PRESETS[preset.id]);
        break;
      case "fire":
        expect(preset.id).toStartWith("fire/");
        expect(preset.layers).toEqual(["fire"]);
        expect(preset.scene).toEqual(FIRE_PRESETS[preset.id]);
        break;
      case "mix":
        expect(preset.id).toStartWith("mix/");
        expect(preset.layers).toEqual(["rain", "fire"]);
        expect(preset.scene).toEqual(MIX_PRESETS[preset.id]);
        break;
    }
  }
});

test("presets validate, are clamp-stable, and set legal fuel and lifecycle values", () => {
  for (const { scene } of listPresets()) {
    const mix = scene.v === 1 ? liftV1(scene) : scene;
    expect(MixSchema.parse(mix)).toEqual(mix);
    expect(clampMix(mix)).toEqual(mix);
    for (const layer of mix.layers) {
      if (layer.type === "fire")
        expect(woodFraction(layer.params.fuel)).toBeGreaterThanOrEqual(0);
    }
  }
  for (const [
    id,
    {
      layers: [fire],
    },
  ] of Object.entries(FIRE_PRESETS)) {
    const steady = id === "fire/embers" || id === "fire/gas-log";
    expect(fire.params.life.mode).toBe(steady ? "steady" : "tended");
  }
  expect(FIRE_PRESETS["fire/coal-grate"].layers[0].params.fuel).toMatchObject({
    coal: 0.9,
    gas: 0.1,
    electric: 0,
  });
});

test("matches the named rain bases and prescribed mix overrides", () => {
  const cases = [
    ["mix/hearth-rain", "window-storm", "fire/wood-hearth", -5, "indoors"],
    [
      "mix/cabin-storm",
      "distant-thunderstorm",
      "fire/wood-stove",
      0,
      "indoors",
    ],
    ["mix/hall-thunder", "tin-roof-night", "fire/yule-log", 0, "indoors"],
    ["mix/campfire-drizzle", "drizzle-leaves", "fire/campfire", -8, "open"],
    ["mix/sleepy-embers", "drizzle-leaves", "fire/wood-hearth", -14, "indoors"],
  ] as const;
  for (const [id, rainId, fireId, gain, listener] of cases) {
    const mix = MIX_PRESETS[id];
    const [rain, fire] = mix.layers;
    if (rain?.type !== "rain" || fire?.type !== "fire")
      throw new Error("Expected rain then fire");
    const base = PRESETS[rainId];
    expect(rain.gain).toBe(gain);
    expect(fire.gain).toBe(0);
    expect(mix.shared.env.listener).toBe(listener);
    expect(mix.shared.wind).toEqual(
      id === "mix/cabin-storm"
        ? { ...base.wind, speed: 0.45 }
        : id === "mix/sleepy-embers"
          ? { ...base.wind, speed: 0 }
          : base.wind,
    );
    expect(rain.params).toEqual({
      rain:
        id === "mix/sleepy-embers"
          ? { ...base.rain, intensity: 0.45 }
          : base.rain,
      surfaces: base.surfaces,
      thunder:
        id === "mix/cabin-storm"
          ? { ...base.thunder, distance: 4 }
          : base.thunder,
    });
    if (id === "mix/hall-thunder")
      expect(rain.params.thunder.rate).toBeGreaterThan(0);
    const fireParams = FIRE_PRESETS[fireId].layers[0].params;
    expect(fire.params).toEqual(
      id === "mix/sleepy-embers"
        ? {
            ...fireParams,
            fire: { ...fireParams.fire, distance: 2.5 },
            life: { ...fireParams.life, mode: "sleep", sleepMin: 60 },
            foley: { ...fireParams.foley, purr: 0.3 },
          }
        : fireParams,
    );
  }
});
