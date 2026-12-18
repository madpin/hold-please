// Local mix entries and versioned persistence.
import { clampScene, type Scene, SceneSchema } from "@hold-please/scene";
import { z } from "zod";
import { read, save } from "./persist";

const LIMIT = 50;
export const MIX_LABEL_LIMIT = 60;
const mixSchema = z.object({
  id: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{8}$/),
  label: z.string().trim().min(1).max(MIX_LABEL_LIMIT),
  scene: SceneSchema,
});

export type Mix = z.output<typeof mixSchema>;

export function listMixes(storage?: Parameters<typeof read>[1]): Mix[] {
  const data: unknown = read("mixes", storage);
  if (!Array.isArray(data)) return [];
  const mixes: Mix[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    const { data: mix } = mixSchema.safeParse(item);
    if (!mix || seen.has(mix.id)) continue;
    seen.add(mix.id);
    mixes.push({ ...mix, scene: clampScene(mix.scene) });
    if (mixes.length === LIMIT) break;
  }
  return mixes;
}

export function addMix(mixes: Mix[], id: string, scene: Scene): Mix[] {
  const label = mixes.find((mix) => mix.id === id)?.label ?? scene.name;
  return [{ id, label, scene }, ...removeMix(mixes, id)].slice(0, LIMIT);
}

export function renameMix(mixes: Mix[], id: string, name: string): Mix[] {
  const label = name.trim().slice(0, MIX_LABEL_LIMIT);
  return label
    ? mixes.map((mix) => (mix.id === id ? { ...mix, label } : mix))
    : mixes;
}

export function removeMix(mixes: Mix[], id: string): Mix[] {
  return mixes.filter((mix) => mix.id !== id);
}

export function saveMixes(mixes: Mix[], storage?: Parameters<typeof save>[2]) {
  save("mixes", mixes, storage);
}
