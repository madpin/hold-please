// Versioned scene and preference storage with validated defaults.
import {
  clampScene,
  createDefaultScene,
  getPreset,
  SceneSchema,
} from "@hold-please/scene";
export type Prefs = {
  volume: number;
  muted: boolean;
  sleepMin: number;
  fadeSec: number;
  quality: "Auto" | "High" | "Medium" | "Low";
  visuals: "off" | "calm" | "full";
  promptPrivacy?: "free" | "custom";
  collapsed: boolean;
};
type StorageLike = Pick<Storage, "getItem" | "setItem">;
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
export function save(key: string, data: unknown, storage?: StorageLike) {
  try {
    (storage ?? localStorage).setItem(
      `hp.v1.${key}`,
      JSON.stringify({ v: 1, data }),
    );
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
  return p;
}
