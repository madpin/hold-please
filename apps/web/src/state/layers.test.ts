import { describe, expect, test } from "bun:test";
import {
  clampScene,
  composeMix,
  createDefaultScene,
  FIRE_PARAMS,
  FIRE_PRESETS,
  liftV1,
  MIX_PRESETS,
  PARAMS,
  type Parameter,
  PRESETS,
} from "@hold-please/scene";
import type { Capabilities } from "../net/config";
import {
  addLayerPatch,
  applyCapabilitiesPatch,
  currentMix,
  defaultFireLayer,
  FIRE_DROPPED,
  fireAvailable,
  initialMixState,
  type Layers,
  loadMixPatch,
  loadPresetPatch,
  type MixState,
  persistedMix,
  RAIN_ONLY,
  removeLayerPatch,
  setLayerGainPatch,
  setParamPatch,
  shouldPersist,
  splitAny,
  toggleMutePatch,
  toggleSoloPatch,
  UNITY,
} from "./layers";

const OFF: Capabilities = {
  fire: false,
  layers: ["rain"],
  sceneVersions: [1],
};
const ON: Capabilities = {
  fire: true,
  layers: ["rain", "fire"],
  sceneVersions: [1, 2],
};
const scene = createDefaultScene(7);
const hearth = MIX_PRESETS["mix/hearth-rain"];

function state(patch: Partial<MixState> = {}): MixState {
  return {
    scene,
    preset: "",
    layers: RAIN_ONLY,
    capabilities: ON,
    capabilitiesReady: true,
    stash: null,
    keepSaved: false,
    notice: "",
    ...patch,
  };
}
function apply(s: MixState, patch: Partial<MixState> | null) {
  if (!patch) throw new Error("expected a patch");
  return { ...s, ...patch };
}
const withFire = () =>
  state({ layers: { rain: UNITY, fire: defaultFireLayer() } });

describe("compose and split", () => {
  test("a v1 scene keeps its object and rain-only unity layers", () => {
    const split = splitAny(scene);
    expect(split.scene).toBe(scene);
    expect(split.layers).toEqual(RAIN_ONLY);
    expect(currentMix(split)).toBe(scene);
  });

  test("a v2 mix splits and composes back to the same mix", () => {
    const split = splitAny(hearth);
    expect(split.layers.rain?.gain).toBe(-5);
    expect(split.layers.fire?.type).toBe("fire");
    expect(currentMix(split)).toEqual(hearth);
    expect(JSON.stringify(split.scene)).toBe(
      JSON.stringify(clampScene(split.scene)),
    );
  });

  test("a rain-only v2 at unity lowers to a v1 scene", () => {
    const split = splitAny(liftV1(scene));
    expect(split.layers).toEqual(RAIN_ONLY);
    expect(JSON.stringify(split.scene)).toBe(JSON.stringify(scene));
  });
});

describe("capabilities", () => {
  const restored = { ...splitAny(hearth), preset: "mix/hearth-rain" };

  test("before capabilities a fire mix is stashed, the view rain-only", () => {
    const s = initialMixState(restored, OFF);
    expect(s.layers).toEqual(RAIN_ONLY);
    expect(s.preset).toBe("");
    expect(s.stash?.layers.fire?.type).toBe("fire");
    expect(s.notice).toBe("");
    expect(persistedMix(s)).toEqual({ mix: hearth, preset: "mix/hearth-rain" });
  });

  test("fire on activates the stash without counting as an edit", () => {
    const s = initialMixState(restored, OFF);
    const next = apply(s, applyCapabilitiesPatch(s, ON));
    expect(next.layers).toEqual(restored.layers);
    expect(next.preset).toBe("mix/hearth-rain");
    expect(next.stash).toBeNull();
    expect(currentMix(next)).toEqual(hearth);
    expect(shouldPersist(next, s, false)).toEqual({
      edited: false,
      save: false,
    });
  });

  test("fire off drops the layer with a notice, keeps the stored one", () => {
    const s = initialMixState(restored, OFF);
    const next = apply(s, applyCapabilitiesPatch(s, OFF));
    expect(next.notice).toBe(FIRE_DROPPED);
    expect(next.layers).toEqual(RAIN_ONLY);
    expect(next.keepSaved).toBe(true);
    expect(next.stash).toBeNull();
    expect(shouldPersist(next, s, false).save).toBe(false);
    // Starting playback does not overwrite it either; an edit does.
    expect(shouldPersist({ ...next }, next, true).save).toBe(false);
    const edited = apply(next, setParamPatch(next, "rain.intensity", 0.9));
    expect(shouldPersist(edited, next, false)).toEqual({
      edited: true,
      save: true,
    });
    expect(currentMix(edited).v).toBe(1);
  });

  test("unreachable keeps the held mix and its storage, fire stays off", () => {
    const down: Capabilities = { ...OFF, unreachable: true };
    const s = initialMixState(restored, OFF);
    const patch = applyCapabilitiesPatch(s, down);
    expect(patch).not.toHaveProperty("layers");
    expect(patch).not.toHaveProperty("notice");
    expect(patch).not.toHaveProperty("stash");
    const ready = apply(s, patch);
    expect(ready.capabilitiesReady).toBe(true);
    expect(fireAvailable({ capabilities: down })).toBe(false);
    expect(ready.stash).toBe(s.stash);
    expect(ready.keepSaved).toBe(true);
    expect(persistedMix(ready)).toEqual({
      mix: hearth,
      preset: "mix/hearth-rain",
    });
    expect(shouldPersist(ready, s, true).save).toBe(false);
    // An edit keeps the fire layer in storage and the rain edit with it.
    const edited = apply(ready, setParamPatch(ready, "rain.intensity", 0.2));
    const saved = persistedMix(edited);
    expect(saved.mix.v).toBe(2);
    expect(saved.mix).toEqual(composeMix(edited.scene, restored.layers));
  });

  test("unreachable with nothing held changes nothing else", () => {
    const s = initialMixState(
      { scene, preset: "drizzle-leaves", layers: RAIN_ONLY },
      OFF,
    );
    const next = apply(
      s,
      applyCapabilitiesPatch(s, { ...OFF, unreachable: true }),
    );
    expect(next.layers).toBe(s.layers);
    expect(next.notice).toBe("");
    expect(next.preset).toBe("drizzle-leaves");
  });

  test("a fire-only mix falls back to rain at unity when fire is off", () => {
    const fireOnly = FIRE_PRESETS["fire/campfire"];
    const s = initialMixState({ ...splitAny(fireOnly), preset: "" }, OFF);
    const next = apply(s, applyCapabilitiesPatch(s, OFF));
    expect(next.layers).toEqual(RAIN_ONLY);
    expect(currentMix(next).v).toBe(1);
    expect(next.notice).toBe(FIRE_DROPPED);
  });

  test("an edit during the wait keeps the stash in storage", () => {
    const s = initialMixState(restored, OFF);
    const edited = apply(s, setParamPatch(s, "rain.intensity", 0.1));
    const saved = persistedMix(edited);
    expect(saved.preset).toBe("");
    expect(saved.mix.v).toBe(2);
    const next = apply(edited, applyCapabilitiesPatch(edited, ON));
    expect(next.preset).toBe("");
    expect(next.scene.rain.intensity).toBe(0.1);
    expect(next.layers.fire?.type).toBe("fire");
  });

  test("a scene replaced during the wait discards the stash", () => {
    const s = initialMixState(restored, OFF);
    const scene = PRESETS["car-rain"];
    const replaced = { ...s, scene, preset: "car-rain" };
    expect(persistedMix(replaced)).toEqual({ mix: scene, preset: "car-rain" });
    for (const caps of [ON, OFF]) {
      const next = apply(replaced, applyCapabilitiesPatch(replaced, caps));
      expect(next.layers).toEqual(RAIN_ONLY);
      expect(next.stash).toBeNull();
      expect(next.preset).toBe("car-rain");
      expect(next.notice).toBe("");
      expect(next.keepSaved).toBe(false);
    }
  });

  test("a v1 restore is untouched by either answer", () => {
    const s = initialMixState(
      { scene, preset: "drizzle-leaves", layers: RAIN_ONLY },
      OFF,
    );
    expect(s.scene).toBe(scene);
    expect(s.stash).toBeNull();
    for (const caps of [ON, OFF]) {
      const next = apply(s, applyCapabilitiesPatch(s, caps));
      expect(next.notice).toBe("");
      expect(next.preset).toBe("drizzle-leaves");
      expect(next.layers).toBe(s.layers);
    }
  });

  test("loading a fire mix after capabilities say off drops it at once", () => {
    const s = state({ capabilities: OFF });
    const next = apply(s, loadMixPatch(s, hearth, "mix/hearth-rain"));
    expect(next.layers).toEqual(RAIN_ONLY);
    expect(next.notice).toBe(FIRE_DROPPED);
    expect(next.stash).toBeNull();
    expect(next.keepSaved).toBe(false);
  });

  test("loading a fire mix with fire on keeps it", () => {
    const s = state();
    const next = apply(s, loadMixPatch(s, hearth, "mix/hearth-rain"));
    expect(currentMix(next)).toEqual(hearth);
    expect(next.notice).toBe("");
  });
});

describe("setParam", () => {
  function sceneEntries() {
    const out: [string, Parameter][] = [];
    for (const [group, value] of Object.entries(PARAMS)) {
      if (typeof (value as { kind?: unknown }).kind === "string") {
        out.push([group, value as Parameter]);
        continue;
      }
      for (const [key, param] of Object.entries(value))
        out.push([`${group}.${key}`, param as Parameter]);
    }
    return out;
  }
  function sample(param: Parameter) {
    if (param.kind === "number") return param.max;
    if (param.kind === "choice") return param.values[param.values.length - 1];
    return !param.default;
  }

  test.each(sceneEntries())("%s patches like GlassPanel", (path, param) => {
    const s = state({ preset: "drizzle-leaves" });
    const value = sample(param);
    const [group, key] = path.split(".");
    const inline = key
      ? { [group]: { ...Reflect.get(scene, group), [key]: value } }
      : { [group]: value };
    const scenePatch = clampScene({ ...scene, ...inline });
    expect(setParamPatch(s, path, value)).toEqual({
      scene: scenePatch,
      preset: "",
    });
  });

  test("rain values are clamped through clampScene", () => {
    const s = state();
    const next = apply(s, setParamPatch(s, "rain.intensity", 9));
    expect(next.scene.rain.intensity).toBe(1);
  });

  const fireEntries: [string, Parameter][] = [];
  for (const [group, params] of Object.entries(FIRE_PARAMS))
    for (const [key, param] of Object.entries(params))
      fireEntries.push([`${group}.${key}`, param]);

  test.each(fireEntries)("%s: no-op without fire", (path, param) => {
    expect(setParamPatch(state(), path, sample(param))).toBeNull();
  });

  test.each(fireEntries)("%s sets the fire layer", (path, param) => {
    const s = withFire();
    const value = sample(param);
    const next = apply(s, setParamPatch(s, path, value));
    const [group, key] = path.split(".");
    const values = next.layers.fire?.params ?? {};
    expect(Reflect.get(Reflect.get(values, group), key)).toBe(value);
    expect(next.preset).toBe("");
    expect(next.scene).toBe(s.scene);
  });

  test("fire numbers clamp to the table and bad values are ignored", () => {
    const s = withFire();
    const far = apply(s, setParamPatch(s, "fire.distance", 99));
    expect(far.layers.fire?.params.fire.distance).toBe(30);
    expect(setParamPatch(s, "fire.housing", "bogus")).toBeNull();
    expect(setParamPatch(s, "fire.intensity", "0.5")).toBeNull();
    expect(setParamPatch(s, "fire.intensity", Number.NaN)).toBeNull();
    expect(setParamPatch(s, "fire.nope", 1)).toBeNull();
    expect(setParamPatch(s, "nope.key", 1)).toBeNull();
    expect(setParamPatch(s, "fire.intensity.extra", 1)).toBeNull();
  });

  test("the fuel blend is normalised", () => {
    let s = withFire();
    s = apply(s, setParamPatch(s, "fuel.gas", 0.8));
    s = apply(s, setParamPatch(s, "fuel.coal", 0.8));
    const fuel = s.layers.fire?.params.fuel;
    expect(fuel?.gas).toBeCloseTo(0.5);
    expect(fuel?.coal).toBeCloseTo(0.5);
    expect((fuel?.gas ?? 0) + (fuel?.coal ?? 0)).toBeLessThanOrEqual(1);
  });
});

describe("layer actions", () => {
  test("addLayer adds fire at 0 dB with the table defaults", () => {
    const s = state({ preset: "drizzle-leaves" });
    const next = apply(s, addLayerPatch(s, "fire"));
    const fire = next.layers.fire;
    expect(fire?.gain).toBe(0);
    expect(fire?.mute).toBe(false);
    expect(fire?.solo).toBe(false);
    const { intensity } = FIRE_PARAMS.fire;
    expect(fire?.params.fire.intensity).toBe(intensity.default);
    expect(fire?.params.fire.housing).toBe("hearth");
    expect(next.preset).toBe("");
    expect(addLayerPatch(next, "fire")).toBeNull();
  });

  test("addLayer from a preset resets the gain to 0 dB", () => {
    const [stove] = FIRE_PRESETS["fire/wood-stove"].layers;
    const s = state();
    const patch = addLayerPatch(s, "fire", { ...stove, gain: -6 });
    const fire = apply(s, patch).layers.fire;
    expect(fire?.gain).toBe(0);
    expect(fire?.params.fire.housing).toBe("stove");
  });

  test("with fire off layers cannot change", () => {
    const s = state({ capabilities: OFF });
    expect(addLayerPatch(s, "fire")).toBeNull();
    expect(removeLayerPatch(s, "rain")).toBeNull();
    expect(setLayerGainPatch(s, "rain", -3)).toBeNull();
    expect(toggleMutePatch(s, "rain")).toBeNull();
    expect(toggleSoloPatch(s, "rain")).toBeNull();
  });

  test("a mix keeps at least one layer", () => {
    expect(removeLayerPatch(state(), "rain")).toBeNull();
    const s = withFire();
    const fireOnly = apply(s, removeLayerPatch(s, "rain"));
    expect(fireOnly.layers.rain).toBeNull();
    expect(removeLayerPatch(fireOnly, "fire")).toBeNull();
    const back = apply(fireOnly, addLayerPatch(fireOnly, "rain"));
    expect(back.layers.rain).toEqual(UNITY);
    const rainOnly = apply(back, removeLayerPatch(back, "fire"));
    expect(rainOnly.layers).toEqual(RAIN_ONLY);
  });

  test("gain clamps to -24..+6 dB and ignores NaN", () => {
    const s = withFire();
    const gain = (db: number) =>
      apply(s, setLayerGainPatch(s, "fire", db)).layers.fire?.gain;
    expect(gain(-40)).toBe(-24);
    expect(gain(12)).toBe(6);
    expect(gain(-3.5)).toBe(-3.5);
    expect(setLayerGainPatch(s, "fire", Number.NaN)).toBeNull();
  });

  test("mute and solo toggle and round trip through compose", () => {
    let s = withFire();
    s = apply(s, toggleMutePatch(s, "rain"));
    s = apply(s, toggleSoloPatch(s, "fire"));
    s = apply(s, setLayerGainPatch(s, "rain", -7));
    expect(s.layers.rain).toEqual({ gain: -7, mute: true, solo: false });
    expect(s.layers.fire?.solo).toBe(true);
    const back = splitAny(currentMix(s));
    expect(back.layers).toEqual(s.layers as Layers);
    s = apply(s, toggleMutePatch(s, "rain"));
    expect(s.layers.rain?.mute).toBe(false);
  });
});

describe("loadPreset", () => {
  test("a rain id replaces the scene exactly as the carousel does", () => {
    const s = withFire();
    const next = apply(s, loadPresetPatch(s, "window-storm"));
    expect(next.scene).toBe(PRESETS["window-storm"]);
    expect(next.preset).toBe("window-storm");
    expect(next.layers).toEqual(RAIN_ONLY);
    expect(next.notice).toBe(`Scene loaded: ${PRESETS["window-storm"].name}`);
    const off = state({ capabilities: OFF });
    const loaded = apply(off, loadPresetPatch(off, "window-storm"));
    expect(loaded.scene).toBe(PRESETS["window-storm"]);
  });

  test("a fire id adds or replaces the fire layer and keeps the rest", () => {
    const s = state({ layers: { rain: { ...UNITY, gain: -4 }, fire: null } });
    const next = apply(s, loadPresetPatch(s, "fire/gas-log"));
    expect(next.preset).toBe("fire/gas-log");
    expect(next.scene).toBe(s.scene);
    expect(next.layers.rain?.gain).toBe(-4);
    expect(next.layers.fire).toEqual(FIRE_PRESETS["fire/gas-log"].layers[0]);
    const again = apply(next, loadPresetPatch(next, "fire/candle"));
    expect(again.layers.fire?.params.fire.housing).toBe("candle");
  });

  test("a mix id replaces the whole mix", () => {
    const s = withFire();
    const next = apply(s, loadPresetPatch(s, "mix/hearth-rain"));
    expect(next.preset).toBe("mix/hearth-rain");
    expect(currentMix(next)).toEqual(hearth);
  });

  test("fire and mix ids are refused with fire off; unknown ids always", () => {
    const off = state({ capabilities: OFF });
    expect(loadPresetPatch(off, "fire/gas-log")).toBeNull();
    expect(loadPresetPatch(off, "mix/hearth-rain")).toBeNull();
    expect(loadPresetPatch(state(), "fire/nope")).toBeNull();
  });
});
