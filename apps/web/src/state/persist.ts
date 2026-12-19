// Versioned scene, mix and preference storage with validated defaults.
import {
  type AnyScene,
  clampScene,
  createDefaultScene,
  getPreset,
  listPresets,
  lowerToV1,
  SceneSchema,
  upgradeAnyScene,
} from "@hold-please/scene";
import { type Layers, RAIN_ONLY, splitAny } from "./layers";

export type LayerType = "rain" | "fire";
export type Prefs = {
  volume: number;
  muted: boolean;
  sleepMin: number;
  fadeSec: number;
  quality: "Auto" | "High" | "Medium" | "Low";
  visuals: "off" | "calm" | "full";
  promptPrivacy?: "free" | "custom";
  collapsed: boolean;
  hintsSeen?: boolean;
  // Fire dim mode; absent in older prefs, which read as off.
  dim?: boolean;
  // Absent in prefs written before layers; read through advancedFor().
  advanced?: Partial<Record<LayerType, boolean>>;
};
export type StorageLike = Pick<Storage, "getItem" | "setItem"> &
  Partial<Pick<Storage, "removeItem">>;

export function read(key: string, storage?: StorageLike) {
  try {
    const item = JSON.parse(
      (storage ?? localStorage).getItem(`hp.v1.${key}`) ?? "null",
    );
    return item?.v === 1 ? item.data : undefined;
  } catch {
    return undefined;
  }
}
// Returns whether the write succeeded, so callers can keep the old key on failure.
export function save(
  key: string,
  data: unknown,
  storage?: StorageLike,
): boolean {
  try {
    (storage ?? localStorage).setItem(
      `hp.v1.${key}`,
      JSON.stringify({ v: 1, data }),
    );
    return true;
  } catch {
    return false;
  }
}
export function remove(key: string, storage?: StorageLike) {
  try {
    (storage ?? localStorage).removeItem?.(`hp.v1.${key}`);
  } catch {}
}

export function restoreScene(storage?: StorageLike) {
  const data = read("scene", storage);
  const parsed = SceneSchema.safeParse(data?.scene);
  return parsed.success
    ? {
        scene: clampScene(parsed.data),
        preset:
          typeof data.preset === "string" && getPreset(data.preset)
            ? data.preset
            : "",
      }
    : { scene: createDefaultScene(), preset: "" };
}

let presetIds: Set<string> | undefined;
export function knownPreset(id: unknown): string {
  presetIds ??= new Set(listPresets().map((preset) => preset.id));
  return typeof id === "string" && presetIds.has(id) ? id : "";
}

// Scene, layers and preset: `scene2` (v2) first, then the v1 `scene` key, then defaults.
export function restoreMix(storage?: StorageLike) {
  const data = read("scene2", storage);
  if (
    typeof data?.scene === "object" &&
    data.scene !== null &&
    !Array.isArray(data.scene)
  ) {
    try {
      return {
        ...splitAny(upgradeAnyScene(data.scene)),
        preset: knownPreset(data.preset),
      };
    } catch {}
  }
  const layers: Layers = RAIN_ONLY;
  return { ...restoreScene(storage), layers };
}

// v1-representable mixes go to `scene` exactly as before; others to `scene2`.
export function saveMix(mix: AnyScene, preset: string, storage?: StorageLike) {
  const lowered = mix.v === 1 ? mix : lowerToV1(mix);
  const scene = lowered && lowered !== mix ? clampScene(lowered) : lowered;
  if (scene) {
    if (save("scene", { scene, preset }, storage)) remove("scene2", storage);
  } else if (save("scene2", { scene: mix, preset }, storage)) {
    remove("scene", storage);
  }
}

export function advancedFor(prefs: Prefs, type: LayerType): boolean {
  return prefs.advanced?.[type] ?? false;
}

const LAYER_NAMES = new Set(["rain", "fire"]);
function validAdvanced(value: unknown) {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  for (const [key, on] of Object.entries(value))
    if (!LAYER_NAMES.has(key) || typeof on !== "boolean") return false;
  return true;
}

export function restorePrefs(reduced: boolean, storage?: StorageLike): Prefs {
  const defaults: Prefs = {
    volume: 0.85,
    muted: false,
    sleepMin: 0,
    fadeSec: 30,
    quality: "Auto",
    visuals: reduced ? "calm" : "full",
    collapsed: false,
  };
  const p = read("prefs", storage);
  const range = (n: unknown, min: number, max: number) =>
    typeof n === "number" && n >= min && n <= max;
  if (
    !p ||
    !range(p.volume, 0, 1) ||
    typeof p.muted !== "boolean" ||
    typeof p.collapsed !== "boolean" ||
    !(p.sleepMin === 0 || range(p.sleepMin, 5, 480)) ||
    !range(p.fadeSec, 5, 120) ||
    !["Auto", "High", "Medium", "Low"].includes(p.quality) ||
    !["off", "calm", "full"].includes(p.visuals)
  )
    return defaults;
  const { advanced, dim, ...rest } = p;
  const clean = { ...rest } as typeof p;
  if ("advanced" in p && validAdvanced(advanced)) clean.advanced = advanced;
  if ("dim" in p && typeof dim === "boolean") clean.dim = dim;
  return clean;
}
