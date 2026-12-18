import { expect, test } from "bun:test";
import { createDefaultScene } from "@hold-please/scene";
import {
  addMix,
  listMixes,
  type Mix,
  removeMix,
  renameMix,
  saveMixes,
} from "./mixes";
import { save } from "./persist";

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
