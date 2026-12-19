import { describe, expect, test } from "bun:test";
import {
  createDefaultScene,
  FIRE_PRESETS,
  liftV1,
  MIX_PRESETS,
  PRESETS,
} from "@hold-please/scene";
import { currentMix, type Layers, RAIN_ONLY } from "./layers";
import {
  advancedFor,
  type Prefs,
  read,
  remove,
  restoreMix,
  restorePrefs,
  restoreScene,
  save,
  saveMix,
} from "./persist";

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const v1Fixtures = [
  ["default scene", createDefaultScene(42), ""],
  ["rain preset", PRESETS["window-storm"], "window-storm"],
  ["edited preset", { ...PRESETS["tin-roof-night"], name: "Mine" }, ""],
] as const;

describe("v1 scene key", () => {
  test.each(v1Fixtures)("%s: no-op save keeps bytes", (_, scene, preset) => {
    const storage = memory();
    // The exact write the previous client makes.
    const raw = JSON.stringify({ v: 1, data: { scene, preset } });
    storage.setItem("hp.v1.scene", raw);
    const old = restoreScene(storage);
    const restored = restoreMix(storage);
    expect(restored.scene).toEqual(old.scene);
    expect(restored.preset).toBe(preset);
    expect(restored.layers).toEqual(RAIN_ONLY);
    saveMix(currentMix(restored), restored.preset, storage);
    expect(storage.getItem("hp.v1.scene")).toBe(raw);
    expect([...storage.data.keys()]).toEqual(["hp.v1.scene"]);
  });

  test("restoreScene keeps its old contract and ignores scene2", () => {
    const storage = memory();
    saveMix(MIX_PRESETS["mix/hearth-rain"], "mix/hearth-rain", storage);
    expect(restoreScene(storage).preset).toBe("");
    expect(restoreScene(storage).scene.v).toBe(1);
  });
});

describe("layer round trip", () => {
  const scene = PRESETS["drizzle-leaves"];
  const fire = FIRE_PRESETS["fire/wood-stove"].layers[0];
  const cases: [string, Layers][] = [
    ["rain only", RAIN_ONLY],
    [
      "rain with gain, mute and solo",
      { rain: { gain: -6, mute: true, solo: true }, fire: null },
    ],
    ["fire only", { rain: null, fire }],
    ["rain and fire", { rain: { gain: -5, mute: false, solo: false }, fire }],
    [
      "rain and fire with mute and solo",
      {
        rain: { gain: 3, mute: true, solo: false },
        fire: { ...fire, gain: -12.5, mute: false, solo: true },
      },
    ],
  ];

  test.each(cases)("%s", (_, layers) => {
    const storage = memory();
    const mix = currentMix({ scene, layers });
    saveMix(mix, "", storage);
    const restored = restoreMix(storage);
    expect(restored.layers).toEqual(layers);
    if (layers.rain) expect(restored.scene).toEqual(scene);
    else expect(restored.scene.env).toEqual(scene.env);
    expect(currentMix(restored)).toEqual(mix);
  });
});

describe("scene and scene2 keys", () => {
  test("writing one kind deletes the other", () => {
    const storage = memory();
    const scene = createDefaultScene(3);
    saveMix(scene, "", storage);
    expect(read("scene", storage)).toBeDefined();
    saveMix(MIX_PRESETS["mix/cabin-storm"], "mix/cabin-storm", storage);
    expect(read("scene", storage)).toBeUndefined();
    expect(read("scene2", storage).scene.v).toBe(2);
    saveMix(scene, "", storage);
    expect(read("scene2", storage)).toBeUndefined();
    expect(read("scene", storage).scene).toEqual(scene);
  });

  test("a v2 mix that lowers to v1 is written under scene", () => {
    const storage = memory();
    const scene = createDefaultScene(5);
    saveMix(liftV1(scene), "", storage);
    expect(read("scene2", storage)).toBeUndefined();
    const written = read("scene", storage).scene;
    expect(JSON.stringify(written)).toBe(JSON.stringify(scene));
  });

  test("scene2 is preferred and fire and mix preset ids survive", () => {
    const storage = memory();
    save("scene", { scene: createDefaultScene(1), preset: "" }, storage);
    const stored = [
      ["fire/wood-hearth", FIRE_PRESETS["fire/wood-hearth"]],
      ["mix/hearth-rain", MIX_PRESETS["mix/hearth-rain"]],
    ] as const;
    for (const [id, mix] of stored) {
      save("scene2", { scene: mix, preset: id }, storage);
      const restored = restoreMix(storage);
      expect(restored.preset).toBe(id);
      expect(currentMix(restored)).toEqual(mix);
    }
    const candle = FIRE_PRESETS["fire/candle"];
    save("scene2", { scene: candle, preset: "fire/nope" }, storage);
    expect(restoreMix(storage).preset).toBe("");
  });

  test.each([
    ["broken JSON", "{oops"],
    ["wrong envelope", JSON.stringify({ v: 9, data: {} })],
    ["missing scene", JSON.stringify({ v: 1, data: { preset: "x" } })],
    [
      "unsupported version",
      JSON.stringify({ v: 1, data: { scene: { v: 7 } } }),
    ],
    ["array scene", JSON.stringify({ v: 1, data: { scene: [] } })],
  ])("corrupt scene2 (%s) falls back to scene without throwing", (_, raw) => {
    const storage = memory();
    const scene = createDefaultScene(9);
    save("scene", { scene, preset: "" }, storage);
    storage.setItem("hp.v1.scene2", raw);
    const restored = restoreMix(storage);
    expect(restored.scene).toEqual(scene);
    expect(restored.layers).toEqual(RAIN_ONLY);
  });

  test("nothing stored gives the defaults", () => {
    const restored = restoreMix(memory());
    expect(restored.preset).toBe("");
    expect(restored.layers).toEqual(RAIN_ONLY);
    expect(restored.scene.v).toBe(1);
  });

  test("an invalid v2 mix is clamped rather than dropped", () => {
    const storage = memory();
    save(
      "scene2",
      {
        scene: {
          v: 2,
          name: "Odd",
          layers: [{ type: "fire", gain: 40, params: { fire: { size: 9 } } }],
        },
        preset: "",
      },
      storage,
    );
    const { layers } = restoreMix(storage);
    expect(layers.fire?.gain).toBe(6);
    expect(layers.fire?.params.fire.size).toBe(1);
  });

  test("remove tolerates a storage without removeItem", () => {
    const { getItem, setItem } = memory();
    expect(() => remove("scene2", { getItem, setItem })).not.toThrow();
  });
});

describe("prefs", () => {
  const stored: Prefs = {
    volume: 0.5,
    muted: true,
    sleepMin: 30,
    fadeSec: 20,
    quality: "High",
    visuals: "calm",
    collapsed: true,
  };

  test("old prefs without advanced load as they are", () => {
    const storage = memory();
    save("prefs", stored, storage);
    const prefs = restorePrefs(false, storage);
    expect(prefs).toEqual(stored);
    expect("advanced" in prefs).toBe(false);
    expect(advancedFor(prefs, "fire")).toBe(false);
  });

  test("dim defaults to off and round-trips", () => {
    const storage = memory();
    save("prefs", stored, storage);
    expect(restorePrefs(false, storage).dim).toBeUndefined();
    save("prefs", { ...stored, dim: true }, storage);
    expect(restorePrefs(false, storage).dim).toBe(true);
    save("prefs", { ...stored, dim: false }, storage);
    expect(restorePrefs(false, storage).dim).toBe(false);
  });

  test("a non-boolean dim is dropped", () => {
    const storage = memory();
    save("prefs", { ...stored, dim: "yes" }, storage);
    expect("dim" in restorePrefs(false, storage)).toBe(false);
  });

  test("invalid advanced and dim are each dropped", () => {
    const storage = memory();
    save(
      "prefs",
      { ...stored, advanced: { rain: "yes" }, dim: "yes" },
      storage,
    );
    const restored = restorePrefs(false, storage);
    expect("dim" in restored).toBe(false);
    expect("advanced" in restored).toBe(false);
  });

  test("advanced is remembered per layer", () => {
    const storage = memory();
    save("prefs", { ...stored, advanced: { fire: true } }, storage);
    const prefs = restorePrefs(false, storage);
    expect(advancedFor(prefs, "fire")).toBe(true);
    expect(advancedFor(prefs, "rain")).toBe(false);
  });

  test.each([
    ["a string", "yes"],
    ["an array", [true]],
    ["a non-boolean", { fire: 1 }],
    ["an unknown layer", { wind: true }],
  ])("a malformed advanced (%s) drops only that field", (_, advanced) => {
    const storage = memory();
    save("prefs", { ...stored, advanced }, storage);
    expect(restorePrefs(false, storage)).toEqual(stored);
  });
});

describe("failed writes keep the other key", () => {
  const failing = (key: string) => {
    const items = new Map<string, string>();
    return {
      items,
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (k === `hp.v1.${key}`) throw new Error("quota");
        items.set(k, v);
      },
      removeItem: (k: string) => void items.delete(k),
    };
  };
  test("a failed scene write does not remove scene2", () => {
    const storage = failing("scene");
    storage.items.set("hp.v1.scene2", '{"v":1,"data":{"scene":{}}}');
    saveMix(createDefaultScene(), "", storage);
    expect(storage.items.has("hp.v1.scene2")).toBe(true);
  });
});
