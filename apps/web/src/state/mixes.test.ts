import { expect, test } from "bun:test";
import {
  type AnyScene,
  createDefaultScene,
  FIRE_PRESETS,
  MIX_PRESETS,
  PRESETS,
  SceneSchema,
} from "@hold-please/scene";
import {
  addMix,
  listAllMixes,
  listMixes,
  type Mix,
  type MixEntry,
  removeMix,
  renameMix,
  saveAllMixes,
  saveMixes,
} from "./mixes";
import { read, save } from "./persist";

const first = "Abcdef12";
const second = "Abcdef13";
const scene = createDefaultScene(42);

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
}

test("saves newest first and deduplicates by server id, preserving the local label", () => {
  const storage = memory();
  const renamed = renameMix(addMix([], first, scene), first, "My rain");
  const mixes = addMix(renamed, second, scene);
  expect(mixes.map((mix) => mix.id)).toEqual([second, first]);
  saveMixes(addMix(mixes, first, scene), storage);
  expect(listMixes(storage)).toEqual([
    { id: first, label: "My rain", scene },
    { id: second, label: scene.name, scene },
  ]);
});

test("caps the library at 50 scenes", () => {
  let mixes: Mix[] = [];
  const ids = [..."123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"];
  for (const suffix of ids) mixes = addMix(mixes, `Abcdef1${suffix}`, scene);
  expect(mixes).toHaveLength(50);
  expect(mixes.map((mix) => mix.id)).toEqual(
    ids
      .reverse()
      .slice(0, 50)
      .map((suffix) => `Abcdef1${suffix}`),
  );
});

test("rename and remove affect only the local entry", () => {
  const original = addMix([], first, scene);
  const renamed = renameMix(original, first, "  Rain at night  ");
  expect(renamed[0]).toEqual({ id: first, scene, label: "Rain at night" });
  expect(original[0].label).toBe(scene.name);
  expect(removeMix(renamed, first)).toEqual([]);
  expect(renamed).toHaveLength(1);
});

test("drops invalid entries and ignores corrupt storage", () => {
  const storage = memory();
  const valid = { id: first, label: "Rain", scene };
  save(
    "mixes",
    [
      null,
      { ...valid, id: "bad id" },
      { ...valid, label: " " },
      { ...valid, scene: { v: 99 } },
      valid,
      valid,
    ],
    storage,
  );
  expect(listMixes(storage)).toEqual([valid]);
  storage.setItem("hp.v1.mixes", "{broken");
  expect(listMixes(storage)).toEqual([]);
});

function full() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}
const hearth = MIX_PRESETS["mix/hearth-rain"];
const campfire = FIRE_PRESETS["fire/campfire"];
const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ids = [...alphabet].map((suffix) => `Abcdef1${suffix}`);

test("an old v1 library loads unchanged; a no-op save keeps it", () => {
  const storage = full();
  const old = [
    { id: ids[0], label: "Mine", scene },
    { id: ids[1], label: "Storm", scene: PRESETS["window-storm"] },
  ];
  storage.setItem("hp.v1.mixes", JSON.stringify({ v: 1, data: old }));
  const before = storage.getItem("hp.v1.mixes");
  expect(listAllMixes(storage)).toEqual(old);
  saveAllMixes(listAllMixes(storage), storage);
  expect(storage.getItem("hp.v1.mixes")).toBe(before);
  expect(storage.data.has("hp.v1.mixes2")).toBe(false);
});

test("saveAllMixes splits by key and listAllMixes merges newest first", () => {
  const storage = full();
  let mixes: MixEntry[] = [];
  mixes = addMix(mixes, ids[0], scene);
  mixes = addMix<AnyScene>(mixes, ids[1], hearth);
  mixes = addMix<AnyScene>(mixes, ids[2], PRESETS["car-rain"]);
  mixes = addMix<AnyScene>(mixes, ids[3], campfire);
  mixes = addMix<AnyScene>(mixes, ids[4], hearth);
  saveAllMixes(mixes, storage);
  expect(listMixes(storage).map((mix) => mix.id)).toEqual([ids[2], ids[0]]);
  const v2 = read("mixes2", storage) as { id: string; scene: { v: number } }[];
  expect(v2.map((entry) => entry.id)).toEqual([ids[4], ids[3], ids[1]]);
  expect(v2.every((entry) => entry.scene.v === 2)).toBe(true);
  const listed = listAllMixes(storage);
  expect(listed.map((mix) => mix.id)).toEqual([
    ids[4],
    ids[3],
    ids[2],
    ids[1],
    ids[0],
  ]);
  expect(listed[1].scene).toEqual(campfire);
  // Every v1 entry under `mixes` is a v1 Scene an old client can parse.
  for (const entry of read("mixes", storage))
    expect(SceneSchema.safeParse(entry.scene).success).toBe(true);
});

test("removing the last v2 entry removes mixes2", () => {
  const storage = full();
  saveAllMixes(addMix<AnyScene>([], ids[0], hearth), storage);
  expect(storage.data.has("hp.v1.mixes2")).toBe(true);
  saveAllMixes(removeMix(listAllMixes(storage), ids[0]), storage);
  expect(storage.data.has("hp.v1.mixes2")).toBe(false);
  expect(listAllMixes(storage)).toEqual([]);
});

test("the v1-only flow never touches mixes2", () => {
  const storage = full();
  saveAllMixes(
    addMix<AnyScene>(addMix<AnyScene>([], ids[0], scene), ids[1], hearth),
    storage,
  );
  const before = storage.getItem("hp.v1.mixes2");
  saveMixes(addMix(listMixes(storage), ids[2], scene), storage);
  saveMixes(removeMix(listMixes(storage), ids[0]), storage);
  saveMixes(renameMix(listMixes(storage), ids[2], "New"), storage);
  saveMixes([], storage);
  expect(storage.getItem("hp.v1.mixes2")).toBe(before);
  // Its anchor is gone, so the v2 entry sorts last.
  saveMixes(addMix(listMixes(storage), ids[3], scene), storage);
  expect(listAllMixes(storage).map((mix) => mix.id)).toEqual([ids[3], ids[1]]);
});

test("the anchor keeps a v2 entry in place after old-client adds", () => {
  const storage = full();
  saveAllMixes(
    addMix<AnyScene>(addMix<AnyScene>([], ids[0], scene), ids[1], hearth),
    storage,
  );
  saveMixes(addMix(listMixes(storage), ids[2], scene), storage);
  expect(listAllMixes(storage).map((mix) => mix.id)).toEqual([
    ids[2],
    ids[1],
    ids[0],
  ]);
});

test("the limit is 50 across both keys", () => {
  const storage = full();
  let mixes: MixEntry[] = [];
  for (const [index, id] of ids.entries())
    mixes = addMix<AnyScene>(mixes, id, index % 2 ? hearth : scene);
  expect(mixes).toHaveLength(50);
  saveAllMixes(mixes, storage);
  const listed = listAllMixes(storage);
  expect(listed).toHaveLength(50);
  expect(listed.map((mix) => mix.id)).toEqual(mixes.map((mix) => mix.id));
  // Over-full storage (an old client added more) is capped on read.
  const more = ids.map((id) => ({ id: `Z${id.slice(1)}`, label: "x", scene }));
  saveMixes(more, storage);
  expect(listAllMixes(storage)).toHaveLength(50);
});

test("corrupt v2 entries and duplicate ids are dropped", () => {
  const storage = full();
  save("mixes", [{ id: ids[0], label: "Rain", scene }], storage);
  const valid = { id: ids[1], label: "Hearth", scene: hearth, before: null };
  save(
    "mixes2",
    [
      null,
      { ...valid, id: "bad id" },
      { ...valid, label: "" },
      { ...valid, scene: { v: 99 } },
      { ...valid, scene: "nope" },
      { ...valid, id: ids[0] },
      valid,
      valid,
    ],
    storage,
  );
  expect(listAllMixes(storage)).toEqual([
    { id: ids[0], label: "Rain", scene },
    { id: ids[1], label: "Hearth", scene: hearth },
  ]);
  storage.setItem("hp.v1.mixes2", "{broken");
  expect(listAllMixes(storage)).toEqual([{ id: ids[0], label: "Rain", scene }]);
});
