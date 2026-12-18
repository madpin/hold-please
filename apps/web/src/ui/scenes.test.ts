import { describe, expect, test } from "bun:test";
import {
  createDefaultScene,
  FIRE_PRESETS,
  liftV1,
  listPresets,
  MIX_PRESETS,
  PRESETS,
} from "@hold-please/scene";
import type { Capabilities } from "../net/config";
import {
  defaultFireLayer,
  type Layers,
  type MixState,
  RAIN_ONLY,
  splitAny,
  UNITY,
} from "../state/layers";
import {
  addFromPresetPatch,
  currentKind,
  layerLabel,
  pickPatch,
  presetCaption,
  presetsFor,
  sharedPromise,
  shareText,
  stepPreset,
} from "./scenes";

const ON: Capabilities = {
  fire: true,
  layers: ["rain", "fire"],
  sceneVersions: [1, 2],
};
const OFF: Capabilities = { fire: false, layers: ["rain"], sceneVersions: [1] };
const scene = createDefaultScene(7);
const fire = { ...defaultFireLayer(), gain: -4, mute: true, solo: false };
const state = (layers: Layers, capabilities = ON, preset = ""): MixState => ({
  scene,
  preset,
  layers,
  capabilities,
  capabilitiesReady: true,
  stash: null,
  keepSaved: false,
  notice: "",
});
const rainOnly = state(RAIN_ONLY);
const fireOnly = state({ rain: null, fire });
const both = state({ rain: { gain: -5, mute: false, solo: true }, fire });
const rainId = "window-storm";
const fireId = "fire/wood-stove";
const mixId = "mix/cabin-storm";

describe("catalog", () => {
  const count = (kind: string) =>
    listPresets().filter((p) => p.kind === kind).length;
  test("filters by kind; All is rain, then mixes, then fire", () => {
    expect(presetsFor("fire")).toHaveLength(count("fire"));
    expect(presetsFor("mix")).toHaveLength(count("mix"));
    const all = presetsFor("all").map((p) => p.kind);
    expect(all.indexOf("mix")).toBeGreaterThan(all.lastIndexOf("rain"));
    expect(all.indexOf("fire")).toBeGreaterThan(all.lastIndexOf("mix"));
    expect(all).toHaveLength(
      presetsFor("rain").length + count("fire") + count("mix"),
    );
  });
  test("card captions", () => {
    const [stove] = presetsFor("fire").filter((p) => p.id === fireId);
    expect(presetCaption(stove)).toBe("Stove");
    const [cabin] = presetsFor("mix").filter((p) => p.id === mixId);
    expect(presetCaption(cabin)).toBe("Stove + storm");
    const [rain] = presetsFor("rain").filter((p) => p.id === "car-rain");
    expect(presetCaption(rain)).toMatch(/^Car · /);
  });
});

describe("labels", () => {
  const hearthOnly = FIRE_PRESETS["fire/wood-hearth"];
  const hearthRain = MIX_PRESETS["mix/hearth-rain"];
  test("layerLabel", () => {
    expect(layerLabel(PRESETS["car-rain"], true)).toBe("Car");
    expect(layerLabel(liftV1(PRESETS["car-rain"]), true)).toBe("Car");
    expect(layerLabel(hearthOnly, true)).toBe("Hearth");
    expect(layerLabel(hearthRain, true)).toBe("Hearth + rain");
    expect(layerLabel(hearthRain, false)).toBe("Rain (fire unavailable)");
  });
  test("shareText", () => {
    expect(shareText(scene)).toBe("A rain scene shared from hold-please.");
    expect(shareText(hearthOnly)).toBe(
      "A hearth fire shared from hold-please.",
    );
    expect(shareText(hearthRain)).toBe(
      "A hearth fire with rain, shared from hold-please.",
    );
  });
  test("shared promise", () => {
    expect(sharedPromise(scene, true)).toBe("A rain scene shared with you.");
    expect(sharedPromise(hearthOnly, true)).toBe(
      "A fire scene shared with you.",
    );
    expect(sharedPromise(hearthRain, true)).toBe(
      "A mixed scene shared with you.",
    );
    expect(sharedPromise(hearthRain, false)).toBe(
      "A rain scene shared with you.",
    );
  });
});

describe("pickPatch (apply table)", () => {
  test("mix replaces everything", () => {
    const patch = pickPatch(both, mixId);
    const expected = splitAny(MIX_PRESETS[mixId]);
    expect(patch?.layers).toEqual(expected.layers);
    expect(patch?.scene).toEqual(expected.scene);
    expect(patch?.preset).toBe(mixId);
  });
  test("rain with one layer replaces the whole mix", () => {
    for (const s of [rainOnly, fireOnly]) {
      const patch = pickPatch(s, rainId);
      expect(patch?.layers).toEqual(RAIN_ONLY);
      expect(patch?.scene).toBe(PRESETS[rainId]);
    }
  });
  test("rain with both keeps gains, fire and shared groups", () => {
    const patch = pickPatch(both, rainId);
    expect(patch?.layers).toBeUndefined();
    expect(patch?.scene?.rain).toEqual(PRESETS[rainId].rain);
    expect(patch?.scene?.env).toEqual(scene.env);
    expect(patch?.scene?.wind).toEqual(scene.wind);
    expect(patch?.preset).toBe(rainId);
  });
  test("fire with one layer replaces the whole mix", () => {
    for (const s of [rainOnly, fireOnly]) {
      const patch = pickPatch(s, fireId);
      expect(patch?.layers?.rain).toBeNull();
      expect(patch?.layers?.fire?.params.fire.housing).toBe("stove");
      expect(patch?.layers?.fire?.gain).toBe(0);
    }
  });
  test("fire with both keeps gain, mute, solo and rain", () => {
    const patch = pickPatch(both, fireId);
    expect(patch?.layers?.rain).toBe(both.layers.rain);
    expect(patch?.layers?.fire?.params.fire.housing).toBe("stove");
    expect(patch?.layers?.fire).toMatchObject({
      gain: -4,
      mute: true,
      solo: false,
    });
    expect(patch?.scene).toBeUndefined();
  });
  test("fire and mix picks need the flag; unknown ids do nothing", () => {
    expect(pickPatch(state(RAIN_ONLY, OFF), fireId)).toBeNull();
    expect(pickPatch(state(RAIN_ONLY, OFF), mixId)).toBeNull();
    expect(pickPatch(rainOnly, "nope")).toBeNull();
  });
});

describe("addFromPresetPatch", () => {
  test("adds fire from a preset at 0 dB, keeping rain", () => {
    const patch = addFromPresetPatch(rainOnly, "fire", fireId);
    expect(patch?.layers?.rain).toBe(UNITY);
    expect(patch?.layers?.fire).toMatchObject({
      gain: 0,
      mute: false,
      solo: false,
    });
    expect(patch?.notice).toBe("Fire added");
  });
  test("adds rain from a preset, keeping fire and shared groups", () => {
    const patch = addFromPresetPatch(fireOnly, "rain", rainId);
    expect(patch?.layers).toEqual({ rain: UNITY, fire });
    expect(patch?.scene?.rain).toEqual(PRESETS[rainId].rain);
    expect(patch?.scene?.env).toEqual(scene.env);
  });
  test("refuses existing layers, wrong kinds and flag off", () => {
    expect(addFromPresetPatch(both, "fire", fireId)).toBeNull();
    expect(addFromPresetPatch(fireOnly, "rain", fireId)).toBeNull();
    expect(
      addFromPresetPatch(state(RAIN_ONLY, OFF), "fire", fireId),
    ).toBeNull();
  });
});

describe("stepping by kind", () => {
  test("kind comes from the preset, else the layers", () => {
    expect(currentKind({ preset: fireId, layers: RAIN_ONLY })).toBe("fire");
    expect(currentKind({ preset: "", layers: both.layers })).toBe("mix");
    expect(currentKind({ preset: "", layers: fireOnly.layers })).toBe("fire");
    expect(currentKind({ preset: "", layers: RAIN_ONLY })).toBe("rain");
  });
  test("a visible filter decides what Next steps through", () => {
    const fires = presetsFor("fire");
    const next = stepPreset({ preset: rainId, layers: RAIN_ONLY }, 1, "fire");
    expect(next?.id).toBe(fires[0].id);
    const all = presetsFor("all");
    expect(
      stepPreset(
        { preset: all[all.length - 1].id, layers: RAIN_ONLY },
        1,
        "all",
      )?.id,
    ).toBe(all[0].id);
  });
  test("steps wrap inside the kind", () => {
    const fires = presetsFor("fire");
    const last = fires[fires.length - 1];
    expect(
      stepPreset({ preset: last.id, layers: fireOnly.layers }, 1)?.id,
    ).toBe(fires[0].id);
    expect(
      stepPreset({ preset: fires[0].id, layers: fireOnly.layers }, -1)?.id,
    ).toBe(last.id);
    expect(stepPreset({ preset: "", layers: both.layers }, 1)?.kind).toBe(
      "mix",
    );
  });
});
