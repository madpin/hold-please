// Local mix entries: v1 scenes under `mixes`, v2 mixes under `mixes2`.
import {
  type AnyScene,
  clampScene,
  lowerToV1,
  type Scene,
  type Mix as SceneMix,
  SceneSchema,
  upgradeAnyScene,
} from "@hold-please/scene";
import { z } from "zod";
import { read, remove, type StorageLike, save } from "./persist";

const LIMIT = 50;
export const MIX_LABEL_LIMIT = 60;
const entryShape = {
  id: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{8}$/),
  label: z.string().trim().min(1).max(MIX_LABEL_LIMIT),
};
const mixSchema = z.object({ ...entryShape, scene: SceneSchema });
// `before` anchors a v2 entry above a v1 id (null: below all of them), so the
// merged order survives an old client editing `mixes` alone.
const mix2Schema = z.object({
  ...entryShape,
  scene: z.record(z.string(), z.unknown()),
  before: z.string().nullable().optional(),
});

export type MixEntry<S extends AnyScene = AnyScene> = {
  id: string;
  label: string;
  scene: S;
};
// The v1 entry, as stored under `mixes` and loaded by the rain-only UI.
export type Mix = MixEntry<Scene>;

// v1 entries only, exactly as before; v2 entries are in listAllMixes().
export function listMixes(storage?: StorageLike): Mix[] {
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

function listV2(storage?: StorageLike) {
  const data: unknown = read("mixes2", storage);
  if (!Array.isArray(data)) return [];
  const entries: (MixEntry<SceneMix> & { before: string | null })[] = [];
  for (const item of data) {
    const { data: entry } = mix2Schema.safeParse(item);
    if (!entry) continue;
    try {
      const scene = upgradeAnyScene(entry.scene);
      entries.push({ ...entry, scene, before: entry.before ?? null });
    } catch {}
  }
  return entries;
}

// Both keys merged newest first, validated, deduplicated by id, at most 50.
export function listAllMixes(storage?: StorageLike): MixEntry[] {
  const v1 = listMixes(storage);
  const v2 = listV2(storage);
  const anchors = new Set(v1.map((mix) => mix.id));
  const anchorOf = ({ before }: { before: string | null }) =>
    before !== null && anchors.has(before) ? before : null;
  const merged: MixEntry[] = [];
  for (const mix of v1)
    merged.push(...v2.filter((entry) => anchorOf(entry) === mix.id), mix);
  merged.push(...v2.filter((entry) => anchorOf(entry) === null));
  const seen = new Set<string>();
  const result: MixEntry[] = [];
  for (const { id, label, scene } of merged) {
    if (seen.has(id)) continue;
    seen.add(id);
    result.push({ id, label, scene });
    if (result.length === LIMIT) break;
  }
  return result;
}

export function addMix<S extends AnyScene>(
  mixes: MixEntry<S>[],
  id: string,
  scene: S,
): MixEntry<S>[] {
  const label = mixes.find((mix) => mix.id === id)?.label ?? scene.name;
  return [{ id, label, scene }, ...removeMix(mixes, id)].slice(0, LIMIT);
}

export function renameMix<E extends MixEntry>(
  mixes: E[],
  id: string,
  name: string,
): E[] {
  const label = name.trim().slice(0, MIX_LABEL_LIMIT);
  return label
    ? mixes.map((mix) => (mix.id === id ? { ...mix, label } : mix))
    : mixes;
}

export function removeMix<E extends MixEntry>(mixes: E[], id: string): E[] {
  return mixes.filter((mix) => mix.id !== id);
}

// Writes `mixes` only; v2 entries under `mixes2` are never touched here.
export function saveMixes(mixes: Mix[], storage?: StorageLike) {
  save("mixes", mixes, storage);
}

// Writes the whole library: v1-representable entries to `mixes` (the bytes an
// old client expects), the rest to `mixes2`, which is removed when empty.
export function saveAllMixes(mixes: MixEntry[], storage?: StorageLike) {
  const v1: Mix[] = [];
  const v2: (MixEntry & { before: string | null })[] = [];
  let pending: MixEntry[] = [];
  for (const { id, label, scene } of mixes.slice(0, LIMIT)) {
    const lowered = scene.v === 1 ? scene : lowerToV1(scene);
    if (!lowered) {
      pending.push({ id, label, scene });
      continue;
    }
    v1.push({
      id,
      label,
      scene: lowered === scene ? lowered : clampScene(lowered),
    });
    v2.push(...pending.map((entry) => ({ ...entry, before: id })));
    pending = [];
  }
  v2.push(...pending.map((entry) => ({ ...entry, before: null })));
  // A v2 write that fails keeps the old `mixes2`; `mixes` is written either way.
  if (v2.length) save("mixes2", v2, storage);
  else remove("mixes2", storage);
  save("mixes", v1, storage);
}
