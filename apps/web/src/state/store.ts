// Player scene, layers, capabilities, transport, panel and preference state.
import type { AnyScene, Scene } from "@hold-please/scene";
import { create } from "zustand";
import {
  type Capabilities,
  FALLBACK_CAPABILITIES,
  fetchCapabilities,
} from "../net/config";
import { staleTransition } from "./crossfade";
import {
  addLayerPatch,
  applyCapabilitiesPatch,
  initialMixState,
  type LayerKind,
  loadMixPatch,
  loadPresetPatch,
  type MixState,
  persistedMix,
  removeLayerPatch,
  setLayerGainPatch,
  setParamPatch,
  shouldPersist,
  toggleMutePatch,
  toggleSoloPatch,
} from "./layers";
import {
  type LayerType,
  type Prefs,
  restoreMix,
  restorePrefs,
  save,
  saveMix,
} from "./persist";

export { currentMix, fireAvailable } from "./layers";

const reducedMotion =
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export const player = create(() => ({
  ...initialMixState(restoreMix(), { ...FALLBACK_CAPABILITIES }),
  surpriseHistory: [] as Pick<MixState, "scene" | "layers" | "preset">[],
  prefs: restorePrefs(reducedMotion),
  transitionScene: null as Scene | null,
  playing: false,
  background: "local" as "local" | "connecting" | "stream",
  streamNotice: "",
  // Epoch ms when a full server may be retried; null unless the stream was refused for capacity.
  streamRetryAt: null as number | null,
  begun: false,
  tab: "Rain",
}));
export type PlayerState = ReturnType<typeof player.getState>;

export function prefer(patch: Partial<Prefs>) {
  player.setState((s) => ({ prefs: { ...s.prefs, ...patch } }));
}
export function setAdvanced(type: LayerType, on: boolean) {
  player.setState((s) => ({
    prefs: { ...s.prefs, advanced: { ...s.prefs.advanced, [type]: on } },
  }));
}

function apply(patch: Partial<MixState> | null) {
  if (!patch) return false;
  player.setState(patch);
  return true;
}
const state = () => player.getState();

export const setParam = (path: string, value: string | number | boolean) =>
  apply(setParamPatch(state(), path, value));
export const addLayer = (type: LayerKind) =>
  apply(addLayerPatch(state(), type));
export const removeLayer = (type: LayerKind) =>
  apply(removeLayerPatch(state(), type));
export const setLayerGain = (type: LayerKind, db: number) =>
  apply(setLayerGainPatch(state(), type, db));
export const toggleMute = (type: LayerKind) =>
  apply(toggleMutePatch(state(), type));
export const toggleSolo = (type: LayerKind) =>
  apply(toggleSoloPatch(state(), type));
export const loadPreset = (id: string) => apply(loadPresetPatch(state(), id));
export function loadMix(
  any: AnyScene,
  opts: { preset?: string; notice?: string } = {},
) {
  const patch = loadMixPatch(state(), any, opts.preset);
  player.setState(
    opts.notice !== undefined && !patch.notice
      ? { ...patch, notice: opts.notice }
      : patch,
  );
}
export function applyCapabilities(capabilities: Capabilities) {
  player.setState(applyCapabilitiesPatch(state(), capabilities));
}

let capabilitiesLoad: Promise<Capabilities> | undefined;
// Fetches /api/config once; later calls share the first result.
export function loadCapabilities(fetchImpl?: typeof fetch) {
  capabilitiesLoad ??= fetchCapabilities(fetchImpl).then((capabilities) => {
    applyCapabilities(capabilities);
    return capabilities;
  });
  return capabilitiesLoad;
}

// Asks again after /api/config gave no answer; success mounts the fire UI in place.
let retrying: Promise<Capabilities> | undefined;
export function retryCapabilities(fetchImpl?: typeof fetch) {
  if (retrying) return retrying;
  if (!state().capabilities.unreachable)
    return Promise.resolve(state().capabilities);
  capabilitiesLoad = undefined;
  retrying = loadCapabilities(fetchImpl).finally(() => {
    retrying = undefined;
  });
  return retrying;
}

player.subscribe((s, old) => {
  if (staleTransition(s, old)) player.setState({ transitionScene: null });
  const { edited, save: persist } = shouldPersist(
    s,
    old,
    s.begun && !old.begun,
  );
  if (
    s.surpriseHistory.length &&
    s.surpriseHistory === old.surpriseHistory &&
    (edited || !s.capabilities.fire)
  ) {
    player.setState({ surpriseHistory: [] });
  }
  if (persist) {
    const { mix, preset } = persistedMix(s);
    saveMix(mix, preset);
  }
  if (edited && s.keepSaved) player.setState({ keepSaved: false });
  if (s.prefs !== old.prefs) save("prefs", s.prefs);
});

if (typeof window !== "undefined" && typeof fetch === "function")
  void loadCapabilities();
