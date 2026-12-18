// Engine layer resolution and the worklet updates a mix edit produces.
/// <reference types="bun" />
import { expect, test } from "bun:test";
import { MIX_PRESETS, type Mix, PRESETS } from "@hold-please/scene";
import { engineLayers, fireParamsOf, mixUpdates } from "./mixLayers";

const mix: Mix = MIX_PRESETS["mix/hearth-rain"];
const rain = PRESETS["window-storm"];
const fireGain = mix.layers[1].gain;
function withLayer(
  type: "rain" | "fire",
  change: Record<string, unknown>,
  base: Mix = mix,
): Mix {
  return {
    ...base,
    layers: base.layers.map((layer) =>
      layer.type === type ? ({ ...layer, ...change } as typeof layer) : layer,
    ),
  };
}

test("a v1 scene is one unity rain layer and has no fire", () => {
  expect(engineLayers(rain)).toEqual([{ type: "rain", gain: 0, mute: false }]);
  expect(fireParamsOf(rain)).toBeNull();
  expect(fireParamsOf(mix)).not.toBeNull();
});

test("solo resolves to an effective mute of the other layers", () => {
  const solo = withLayer("fire", { solo: true });
  expect(engineLayers(solo)).toEqual([
    { type: "rain", gain: -5, mute: true },
    { type: "fire", gain: fireGain, mute: false },
  ]);
  const both = withLayer("rain", { solo: true }, solo);
  expect(engineLayers(both).map((l) => l.mute)).toEqual([false, false]);
  const mutedSolo = withLayer("fire", { mute: true }, solo);
  expect(engineLayers(mutedSolo).map((l) => l.mute)).toEqual([true, true]);
});

test("mix edits map to mix, layer and fire parameter updates", () => {
  expect(mixUpdates(mix, mix)).toEqual([]);
  expect(mixUpdates(rain, mix)).toEqual([{ type: "mix" }]);
  expect(mixUpdates(mix, { ...mix, layers: [mix.layers[1]] })).toEqual([
    { type: "mix" },
  ]);
  expect(mixUpdates(mix, withLayer("rain", { gain: -12 }))).toEqual([
    {
      type: "layer",
      layers: [
        { type: "rain", gain: -12, mute: false },
        { type: "fire", gain: fireGain, mute: false },
      ],
    },
  ]);
  const params = fireParamsOf(mix);
  if (!params) throw new Error("Expected a fire layer");
  const fire = { ...params.fire, intensity: params.fire.intensity / 2 };
  const hotter = withLayer("fire", { params: { ...params, fire } });
  expect(mixUpdates(mix, hotter)).toEqual([
    { type: "fireParams", patch: { fire } },
  ]);
});
