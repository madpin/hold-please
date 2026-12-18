// Scene controls and cyclic sky colors.
import type { Scene } from "@hold-please/scene";
export const listeners = ["open", "porch", "indoors", "car", "tent"] as const;
export type Listener = (typeof listeners)[number];
export interface VisualParams {
  intensity: number;
  windSpeed: number;
  windDirection: number;
  listener: Listener;
  timeOfDay: number;
  glass: number;
  blur: number;
  mass?: number;
  city?: number;
  foliage?: number;
  variant?: number;
  cloud?: number;
  flash?: number;
  storm?: number;
  forest?: number;
  meadow?: number;
  roof?: number;
  street?: number;
  /** Fractions of the viewport the UI leaves free: width from the left, height from the top. */
  safeX?: number;
  safeY?: number;
}
export const defaults: Required<VisualParams> = {
  intensity: 0.5,
  windSpeed: 0.2,
  windDirection: 0,
  listener: "open",
  timeOfDay: 22,
  glass: 0.7,
  blur: 0.6,
  mass: 0.45,
  city: 0.5,
  foliage: 0,
  variant: 0,
  cloud: 0.2,
  flash: 0.8,
  storm: 0,
  forest: 0,
  meadow: 0,
  roof: 0,
  street: 1,
  safeX: 1,
  safeY: 1,
};
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Continuous open-air composition weights (summing to one); zero under any shelter. */
export function compositions(scene: Scene) {
  const none = { storm: 0, forest: 0, meadow: 0, roof: 0, street: 0 };
  if (scene.env.listener !== "open") return none;
  if (scene.env.space === "street") return { ...none, street: 1 };
  const plants = scene.surfaces.plants;
  const storm = smooth(0.45, 0.75, scene.rain.distance);
  const forest = smooth(0.55, 0.8, plants * scene.rain.closeness) * (1 - storm);
  const meadow = smooth(0.5, 0.75, plants) * (1 - storm - forest);
  const rest = Math.max(0, 1 - storm - forest - meadow);
  const roof = smooth(0.5, 0.8, scene.surfaces.metal) * rest;
  // Whatever is left (including the default scene) is the night street hero.
  return { storm, forest, meadow, roof, street: rest - roof };
}
/** Part of the viewport left free by the player UI: the desktop panel docks
 * right (400px wide, 24px margins), the mobile sheet peeks over the bottom. */
export function safeArea(width: number, height: number, panel: boolean) {
  if (!panel || width <= 0 || height <= 0) return { safeX: 1, safeY: 1 };
  if (width <= 720) return { safeX: 1, safeY: 0.65 };
  return { safeX: clamp((width - 448) / width, 0.5, 1), safeY: 1 };
}
/** Drop scale relative to the viewport height: narrow screens get drops sized
 * to their short side, so a phone frame matches the desktop one. */
export function dropUnit(width: number, height: number) {
  return clamp(Math.min(width, height) / Math.max(1, height), 0.5, 1);
}
export const clamp = (n: number, min = 0, max = 1) =>
  Math.max(min, Math.min(max, n));
export function normalize(p: Partial<VisualParams>, base = defaults) {
  const result = { ...base };
  for (const key of Object.keys(defaults) as (keyof VisualParams)[]) {
    if (key === "listener") {
      if (p.listener && listeners.includes(p.listener))
        result.listener = p.listener;
      continue;
    }
    const v = p[key];
    if (typeof v === "number" && Number.isFinite(v))
      result[key] = clamp(
        v,
        key === "windDirection" ? -1 : 0,
        key === "timeOfDay" ? 24 : 1,
      );
  }
  return result;
}
const skies = [
  [0, 0x0d182d, 0x526071],
  [4, 0x272944, 0x76687c],
  [6.5, 0x536e91, 0xffac63],
  [9, 0x649bb0, 0xcfdbbc],
  [13, 0x82999e, 0xc3cbc2],
  [18, 0x46566a, 0xc49b7b],
  [22, 0x081329, 0x325162],
];
export function twilight(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  const peak = h < 12 ? 6 : 18;
  const t = clamp(1 - Math.abs(h - peak) / 3);
  return (h < 12 ? -1 : 1) * t * t * (3 - 2 * t);
}
export function daylight(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  const t = clamp(Math.min((h - 5) / 4, (20 - h) / 4));
  return t * t * (3 - 2 * t);
}
export function palette(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  const i = skies.findLastIndex((k) => h >= k[0]);
  const a = skies[i],
    b = skies[(i + 1) % skies.length];
  const t = (h - a[0]) / ((b[0] || 24) - a[0]);
  const blend = t * t * (3 - 2 * t);
  return [1, 2].flatMap((k) =>
    [16, 8, 0].map((shift) => {
      const from = (a[k] >> shift) & 255,
        to = (b[k] >> shift) & 255;
      return (from + (to - from) * blend) / 255;
    }),
  );
}

export function fromScene(scene: Scene) {
  return normalize({
    ...scene.visual,
    intensity: scene.rain.intensity,
    windSpeed: scene.wind.speed,
    windDirection: scene.wind.direction,
    listener: scene.env.listener,
    mass: clamp(
      0.52 * scene.rain.intensity +
        (0.24 * (scene.rain.dropSize - 0.5)) / 1.5 +
        0.24 * scene.surfaces.window -
        0.22 * scene.rain.distance,
    ),
    city:
      scene.env.space === "street" || scene.env.listener === "car"
        ? 1
        : 0.15 + 0.65 * scene.surfaces.asphalt,
    cloud: scene.rain.distance * 0.7,
    foliage: scene.env.space === "street" ? 0 : scene.surfaces.plants,
    ...compositions(scene),
    variant: (Math.imul(scene.seed, 2654435761) >>> 0) / 4294967296,
  });
}
