// Mix layers as the engine sees them (solo resolved to mute) and the worklet updates a mix edit needs.
import type { DeepPartial } from "@hold-please/engine";
import type { AnyScene, FireLayer, FireParams } from "@hold-please/scene";

export type LayerType = "rain" | "fire";
export type EngineLayer = { type: LayerType; gain: number; mute: boolean };
export type MixUpdate =
  | { type: "mix" }
  | { type: "layer"; layers: EngineLayer[] }
  | { type: "fireParams"; patch: DeepPartial<FireParams> };

// Layer fades in the worklet, the engine's default (2.8).
export const LAYER_RAMP_SEC = 0.2;
export const FIRE_PARAM_RAMP_SEC = 0.1;

export function engineLayers(mix: AnyScene): EngineLayer[] {
  if (mix.v === 1) return [{ type: "rain", gain: 0, mute: false }];
  const solo = mix.layers.some((layer) => layer.solo);
  return mix.layers.map((layer) => ({
    type: layer.type,
    gain: layer.gain,
    mute: layer.mute || (solo && !layer.solo),
  }));
}

export function fireParamsOf(mix: AnyScene): FireParams | null {
  if (mix.v === 1) return null;
  const fire = mix.layers.find(
    (layer): layer is FireLayer => layer.type === "fire",
  );
  return fire?.params ?? null;
}

function kinds(mix: AnyScene) {
  const types = engineLayers(mix).map((layer) => layer.type);
  return types.sort().join();
}

// Adding or removing a layer rebuilds the engine mix; anything else is a ramped layer or fire update.
export function mixUpdates(old: AnyScene, next: AnyScene): MixUpdate[] {
  if (kinds(old) !== kinds(next)) return [{ type: "mix" }];
  const updates: MixUpdate[] = [];
  const before = fireParamsOf(old);
  const after = fireParamsOf(next);
  if (before && after && before !== after) {
    const patch: Record<string, unknown> = {};
    for (const group of Object.keys(after) as (keyof FireParams)[])
      if (JSON.stringify(before[group]) !== JSON.stringify(after[group]))
        patch[group] = after[group];
    if (Object.keys(patch).length)
      updates.push({
        type: "fireParams",
        patch: patch as DeepPartial<FireParams>,
      });
  }
  const layers = engineLayers(next);
  if (JSON.stringify(engineLayers(old)) !== JSON.stringify(layers))
    updates.push({ type: "layer", layers });
  return updates;
}
