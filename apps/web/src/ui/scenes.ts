// Scene catalog for the picker: filters, kinds, card labels, share text and how a pick applies.
import {
  type AnyScene,
  createDefaultScene,
  type FireLayer,
  generateFire,
  listPresets,
  PARAMS,
  type Scene,
} from "@hold-please/scene";
import {
  fireAvailable,
  type LayerKind,
  loadMixPatch,
  loadPresetPatch,
  type MixState,
  splitAny,
  UNITY,
} from "../state/layers";

import { rememberSurprise, type SurpriseHistory } from "./fire/surpriseHistory";

export type SceneFilter = "all" | "rain" | "fire" | "mix";
export type Preset = ReturnType<typeof listPresets>[number];
export type PresetKind = Preset["kind"];

export const FILTERS: { id: SceneFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "rain", label: "Rain" },
  { id: "fire", label: "Fire" },
  { id: "mix", label: "Mixes" },
];

export const HOUSING_LABELS: Record<string, string> = {
  hearth: "Hearth",
  stove: "Stove",
  wall: "Wall unit",
  pit: "Fire pit",
  chiminea: "Chiminea",
  camp: "Campfire",
  candle: "Candle",
  torch: "Torch",
  forge: "Forge",
  sauna: "Sauna",
};

export const PLACES: Record<string, string> = {
  open: "Outdoors",
  indoors: "Indoors",
  tent: "Tent",
  car: "Car",
  porch: "Porch",
};

const SHARED_GROUPS = ["env", "wind", "director", "master", "visual"] as const;

const base = createDefaultScene(0);
const surfaces = Object.keys(
  PARAMS.surfaces,
) as (keyof typeof PARAMS.surfaces)[];
// Rain presets whose surfaces are all available, as the rain-only carousel lists them.
export function showsRain(scene: Scene) {
  return surfaces.every(
    (key) =>
      PARAMS.surfaces[key].available ||
      scene.surfaces[key] === base.surfaces[key],
  );
}

const catalog = listPresets().filter(
  (p) => p.kind !== "rain" || showsRain(p.scene),
);
const ORDER: PresetKind[] = ["rain", "mix", "fire"];

export function presetsFor(filter: SceneFilter): Preset[] {
  if (filter !== "all") return catalog.filter((p) => p.kind === filter);
  return ORDER.flatMap((kind) => catalog.filter((p) => p.kind === kind));
}

export function findPreset(id: string) {
  return catalog.find((p) => p.id === id);
}

export function housingLabel(fire: FireLayer) {
  return HOUSING_LABELS[fire.params.fire.housing] ?? fire.params.fire.housing;
}

export function rainShort(scene: Scene) {
  if (scene.thunder.rate > 0 && scene.thunder.distance < 8) return "storm";
  if (scene.rain.intensity < 0.35) return "drizzle";
  return "rain";
}

export function rainCaption(scene: Scene) {
  const place = PLACES[scene.env.listener] ?? scene.env.listener;
  const amount =
    scene.rain.intensity < 0.35
      ? "light rain"
      : scene.rain.intensity > 0.7
        ? "heavy rain"
        : "steady rain";
  return `${place} · ${amount}`;
}

// Card sub-label: rain as today, fire the housing, a mix "Stove + storm".
export function presetCaption(preset: Preset) {
  if (preset.kind === "rain") return rainCaption(preset.scene);
  const { scene, layers } = splitAny(preset.scene);
  if (!layers.fire) return rainCaption(scene);
  if (preset.kind === "fire" || !layers.rain) return housingLabel(layers.fire);
  return `${housingLabel(layers.fire)} + ${rainShort(scene)}`;
}

export function kindOfPreset(id: string): PresetKind | null {
  if (id.startsWith("fire/")) return "fire";
  if (id.startsWith("mix/")) return "mix";
  return id ? "rain" : null;
}

// The kind `[` and `]` step through: the selected preset's, else the layers'.
export function currentKind(s: Pick<MixState, "preset" | "layers">) {
  const kind = kindOfPreset(s.preset);
  if (kind && findPreset(s.preset)) return kind;
  if (s.layers.fire && s.layers.rain) return "mix";
  return s.layers.fire ? "fire" : "rain";
}

// Steps through the visible filter's scenes, or (keys) the current kind's.
export function stepPreset(
  s: Pick<MixState, "preset" | "layers">,
  direction: number,
  filter?: SceneFilter,
) {
  const list = presetsFor(filter ?? currentKind(s));
  if (!list.length) return undefined;
  const index = list.findIndex((p) => p.id === s.preset);
  const from = index < 0 ? (direction < 0 ? 0 : -1) : index;
  return list[(from + direction + list.length) % list.length];
}

type MixLayers = { rain: boolean; fire: FireLayer | null };
function mixLayers(mix: AnyScene): MixLayers {
  if (mix.v === 1) return { rain: true, fire: null };
  const fire = mix.layers.find((l) => l.type === "fire") ?? null;
  return {
    rain: mix.layers.some((l) => l.type === "rain"),
    fire: fire?.type === "fire" ? fire : null,
  };
}

export function layerLabel(mix: AnyScene, fireOn: boolean) {
  const { rain, fire } = mixLayers(mix);
  if (fire && !fireOn) return "Rain (fire unavailable)";
  if (!fire) {
    const { scene } = splitAny(mix);
    return PLACES[scene.env.listener] ?? scene.env.listener;
  }
  return rain ? `${housingLabel(fire)} + rain` : housingLabel(fire);
}

export function shareText(mix: AnyScene) {
  const { rain, fire } = mixLayers(mix);
  if (!fire) return "A rain scene shared from hold-please.";
  const housing = housingLabel(fire).toLowerCase();
  return rain
    ? `A ${housing} fire with rain, shared from hold-please.`
    : `A ${housing} fire shared from hold-please.`;
}

export function sharedPromise(mix: AnyScene, fireOn: boolean) {
  const { rain, fire } = mixLayers(mix);
  if (!fire || !fireOn) return "A rain scene shared with you.";
  return rain
    ? "A mixed scene shared with you."
    : "A fire scene shared with you.";
}

function sharedOf(scene: Scene) {
  return Object.fromEntries(SHARED_GROUPS.map((g) => [g, scene[g]]));
}

// Picking a card (7, "How picking a card applies"); null when it cannot apply.
export function pickPatch(s: MixState, id: string): Partial<MixState> | null {
  const preset = findPreset(id);
  if (!preset) return null;
  const notice = `Scene loaded: ${preset.name}`;
  const both = s.layers.rain !== null && s.layers.fire !== null;
  if (preset.kind === "rain") {
    if (!both) return loadPresetPatch(s, id);
    const scene = { ...preset.scene, ...sharedOf(s.scene) } as Scene;
    return { scene, preset: id, stash: null, keepSaved: false, notice };
  }
  if (!fireAvailable(s)) return null;
  if (preset.kind === "mix" || !both)
    return { ...loadMixPatch(s, preset.scene, id), notice };
  const { fire } = splitAny(preset.scene).layers;
  const current = s.layers.fire;
  if (!fire || !current) return null;
  const { gain, mute, solo } = current;
  return {
    layers: { rain: s.layers.rain, fire: { ...fire, gain, mute, solo } },
    preset: id,
    stash: null,
    keepSaved: false,
    notice,
  };
}

// Adds a layer from a preset of its kind and keeps the other layer as it is.
export function addFromPresetPatch(
  s: MixState,
  type: LayerKind,
  id: string,
): Partial<MixState> | null {
  const preset = findPreset(id);
  if (!fireAvailable(s) || s.layers[type] || !preset) return null;
  const name = type === "fire" ? "Fire" : "Rain";
  const notice = `${name} added`;
  if (type === "rain") {
    if (preset.kind !== "rain") return null;
    const scene = {
      ...preset.scene,
      ...sharedOf(s.scene),
      name: s.scene.name,
      seed: s.scene.seed,
    } as Scene;
    return {
      scene,
      layers: { rain: UNITY, fire: s.layers.fire },
      preset: "",
      notice,
    };
  }
  const { fire } = splitAny(preset.scene).layers;
  if (preset.kind !== "fire" || !fire) return null;
  return {
    layers: { rain: s.layers.rain, fire: { ...fire, ...UNITY } },
    preset: "",
    notice,
  };
}

// Surprise me: a generated fire replaces the fire layer's params, or is added at 0 dB.
export function surprisePatch(
  s: MixState & Partial<SurpriseHistory>,
  seed: number,
): (Partial<MixState> & SurpriseHistory) | null {
  if (!fireAvailable(s)) return null;
  const generated = generateFire(seed);
  const { fire } = splitAny(generated).layers;
  if (!fire) return null;
  const meta = s.layers.fire ?? UNITY;
  const { gain, mute, solo } = meta;
  const { housing, species } = {
    housing: housingLabel(fire).toLowerCase(),
    species: fire.params.fuel.species,
  };
  return {
    surpriseHistory: rememberSurprise(s),
    scene: { ...s.scene, name: generated.name, seed: generated.seed },
    layers: { rain: s.layers.rain, fire: { ...fire, gain, mute, solo } },
    preset: "",
    notice: `Surprise: ${generated.name}, ${housing}, ${species}`,
  };
}
