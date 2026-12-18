// Pure layer state: compose/split, capability gating and the edit actions as patches.
import {
  type AnyScene,
  clampMix,
  clampScene,
  composeMix,
  FIRE_PARAMS,
  type FireLayer,
  type LayerMeta,
  listPresets,
  lowerToV1,
  MixSchema,
  type Parameter,
  PRESETS,
  type Scene,
  splitMix,
} from "@hold-please/scene";
import type { Capabilities } from "../net/config";

export type Layers = { rain: LayerMeta | null; fire: FireLayer | null };
export type LayerKind = keyof Layers;
// A restored or loaded mix held back until the capabilities say whether it can play.
export type Stash = { scene: Scene; layers: Layers; preset: string };
export type MixState = {
  scene: Scene;
  preset: string;
  layers: Layers;
  capabilities: Capabilities;
  capabilitiesReady: boolean;
  stash: Stash | null;
  // Set when a layer was dropped on restore: the stored scene stays until the next edit.
  keepSaved: boolean;
  notice: string;
};

export const GAIN_MIN = -24;
export const GAIN_MAX = 6;
export const UNITY: LayerMeta = Object.freeze({
  gain: 0,
  mute: false,
  solo: false,
});
export const RAIN_ONLY: Layers = Object.freeze({ rain: UNITY, fire: null });
export const FIRE_DROPPED =
  "Fire isn’t available on this server, so the fire layer was removed.";

export function isV1Layers({ rain, fire }: Layers) {
  return (
    fire === null &&
    rain !== null &&
    rain.gain === 0 &&
    !rain.mute &&
    !rain.solo
  );
}

// v1 input keeps its object; v2 input is split and the base normalised to schema order.
export function splitAny(any: AnyScene): { scene: Scene; layers: Layers } {
  if (any.v === 1) return { scene: any, layers: RAIN_ONLY };
  const lowered = lowerToV1(any);
  if (lowered) return { scene: clampScene(lowered), layers: RAIN_ONLY };
  const { base, layers } = splitMix(any);
  return { scene: clampScene(base), layers };
}

export function currentMix(s: Pick<MixState, "scene" | "layers">): AnyScene {
  return isV1Layers(s.layers) ? s.scene : composeMix(s.scene, s.layers);
}

// A stash only counts while the scene is still the one it was stashed with
// (setParam carries it along); any other scene replacement discards it.
function pendingStash(s: MixState) {
  return s.stash && s.stash.scene === s.scene ? s.stash : null;
}

// What storage holds: a pending stash is kept so an early edit cannot lose it.
export function persistedMix(s: MixState): { mix: AnyScene; preset: string } {
  const pending = pendingStash(s);
  if (!pending) return { mix: currentMix(s), preset: s.preset };
  return { mix: composeMix(s.scene, pending.layers), preset: pending.preset };
}

export function shouldPersist(s: MixState, old: MixState, begun: boolean) {
  const activated =
    old.stash !== null && s.stash === null && s.scene === old.scene;
  const edited =
    !activated && (s.scene !== old.scene || s.layers !== old.layers);
  return { edited, save: edited || (begun && !s.keepSaved) };
}

export function fireAvailable(s: Pick<MixState, "capabilities">) {
  return s.capabilities.fire;
}

const rainPresetIds = new Set<string>(Object.keys(PRESETS));

export function loadMixPatch(
  s: MixState,
  any: AnyScene,
  preset = "",
): Partial<MixState> {
  const { scene, layers } = splitAny(any);
  const reset = { scene, preset, stash: null, keepSaved: false };
  if (isV1Layers(layers)) return { ...reset, layers: RAIN_ONLY };
  if (fireAvailable(s)) return { ...reset, layers };
  const view = {
    ...reset,
    layers: RAIN_ONLY,
    preset: rainPresetIds.has(preset) ? preset : "",
  };
  if (!s.capabilitiesReady)
    return { ...view, stash: { scene, layers, preset } };
  return layers.fire ? { ...view, notice: FIRE_DROPPED } : view;
}

export function initialMixState(
  restored: { scene: Scene; preset: string; layers: Layers },
  capabilities: Capabilities,
): MixState {
  const base: MixState = {
    scene: restored.scene,
    preset: restored.preset,
    layers: RAIN_ONLY,
    capabilities,
    capabilitiesReady: false,
    stash: null,
    keepSaved: false,
    notice: "",
  };
  return {
    ...base,
    ...loadMixPatch(
      base,
      currentMix({ scene: restored.scene, layers: restored.layers }),
      restored.preset,
    ),
  };
}

export function applyCapabilitiesPatch(
  s: MixState,
  capabilities: Capabilities,
): Partial<MixState> {
  const patch = { capabilities, capabilitiesReady: true, stash: null };
  const pending = pendingStash(s);
  // No answer: fire is off for now, but a held mix stays held and stored.
  if (capabilities.unreachable && pending)
    return { capabilities, capabilitiesReady: true, keepSaved: true };
  if (capabilities.fire) {
    if (!pending) return patch;
    return { ...patch, layers: pending.layers, preset: pending.preset };
  }
  const active = isV1Layers(s.layers) ? null : s.layers;
  const lost = pending?.layers ?? active;
  if (!lost) return patch;
  return {
    ...patch,
    keepSaved: pending !== null,
    ...(active ? { layers: RAIN_ONLY, preset: "" } : {}),
    ...(lost.fire ? { notice: FIRE_DROPPED } : {}),
  };
}

const FIRE_TABLE: Record<string, Record<string, Parameter>> = FIRE_PARAMS;

function withLayer(
  layers: Layers,
  type: LayerKind,
  layer: LayerMeta | FireLayer | null,
): Layers {
  return type === "rain"
    ? { ...layers, rain: layer }
    : { ...layers, fire: layer as FireLayer | null };
}

function clampFire(layer: unknown): FireLayer | null {
  const [fire] = clampMix({ v: 2, layers: [layer] }).layers;
  return fire?.type === "fire" ? fire : null;
}

export function defaultFireLayer(): FireLayer {
  const [fire] = MixSchema.parse({ v: 2, layers: [{ type: "fire" }] }).layers;
  if (fire?.type !== "fire") throw new Error("Expected a fire layer");
  return fire;
}

// `group.key` paths as GlassPanel patches them, plus the fire groups once a fire layer exists.
export function setParamPatch(
  s: MixState,
  path: string,
  value: string | number | boolean,
): Partial<MixState> | null {
  const [group, key, ...rest] = path.split(".");
  if (rest.length || !group) return null;
  if (Object.hasOwn(FIRE_TABLE, group)) {
    const fire = s.layers.fire;
    const params = FIRE_TABLE[group];
    if (!fire || !key || !Object.hasOwn(params, key)) return null;
    const param = params[key];
    if (
      param.kind === "choice"
        ? !param.values.includes(value as string)
        : typeof value !== param.kind || Number.isNaN(value)
    )
      return null;
    const groupValues = (fire.params as Record<string, object>)[group];
    const next = clampFire({
      ...fire,
      params: { ...fire.params, [group]: { ...groupValues, [key]: value } },
    });
    return next ? { layers: { ...s.layers, fire: next }, preset: "" } : null;
  }
  if (!Object.hasOwn(s.scene, group) || group === "v") return null;
  const patch = key
    ? { [group]: { ...Reflect.get(s.scene, group), [key]: value } }
    : { [group]: value };
  const scene = clampScene({ ...s.scene, ...patch });
  const pending = pendingStash(s);
  return pending
    ? { scene, preset: "", stash: { ...pending, scene, preset: "" } }
    : { scene, preset: "" };
}

function otherLayer(type: LayerKind): LayerKind {
  return type === "rain" ? "fire" : "rain";
}

export function addLayerPatch(
  s: MixState,
  type: LayerKind,
  fire: FireLayer = defaultFireLayer(),
): Partial<MixState> | null {
  if (!fireAvailable(s) || s.layers[type]) return null;
  const layer = type === "rain" ? UNITY : { ...fire, ...UNITY };
  return { layers: withLayer(s.layers, type, layer), preset: "" };
}

// A mix keeps at least one layer: removing the last one is refused.
export function removeLayerPatch(
  s: MixState,
  type: LayerKind,
): Partial<MixState> | null {
  if (!fireAvailable(s) || !s.layers[type] || !s.layers[otherLayer(type)])
    return null;
  return { layers: withLayer(s.layers, type, null), preset: "" };
}

function metaPatch(
  s: MixState,
  type: LayerKind,
  change: (meta: LayerMeta) => Partial<LayerMeta>,
): Partial<MixState> | null {
  const layer = s.layers[type];
  if (!fireAvailable(s) || !layer) return null;
  return {
    layers: withLayer(s.layers, type, { ...layer, ...change(layer) }),
    preset: "",
  };
}

export function clampGain(db: number) {
  return Math.max(GAIN_MIN, Math.min(GAIN_MAX, db));
}

export function setLayerGainPatch(s: MixState, type: LayerKind, db: number) {
  if (typeof db !== "number" || Number.isNaN(db)) return null;
  return metaPatch(s, type, () => ({ gain: clampGain(db) }));
}

export function toggleMutePatch(s: MixState, type: LayerKind) {
  return metaPatch(s, type, (meta) => ({ mute: !meta.mute }));
}

export function toggleSoloPatch(s: MixState, type: LayerKind) {
  return metaPatch(s, type, (meta) => ({ solo: !meta.solo }));
}

// Rain ids replace the whole scene as the carousel does; mix ids replace the mix;
// fire ids add or replace the fire layer and keep the rest.
export function loadPresetPatch(
  s: MixState,
  id: string,
): Partial<MixState> | null {
  const preset = listPresets().find((entry) => entry.id === id);
  if (!preset) return null;
  const notice = `Scene loaded: ${preset.name}`;
  if (preset.kind === "rain")
    return {
      preset: preset.id,
      scene: preset.scene,
      layers: RAIN_ONLY,
      stash: null,
      keepSaved: false,
      notice,
    };
  if (!fireAvailable(s)) return null;
  if (preset.kind === "mix")
    return { ...loadMixPatch(s, preset.scene, preset.id), notice };
  const { fire } = splitAny(preset.scene).layers;
  if (!fire) return null;
  return {
    layers: { rain: s.layers.rain, fire },
    preset: preset.id,
    stash: null,
    keepSaved: false,
    notice,
  };
}
