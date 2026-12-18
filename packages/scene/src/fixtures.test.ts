// Checks the F0b scene fixtures against the v2 mix layer: upgrade, canonical form, hash and v1 round trip.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PRESETS } from "../presets";
import {
  canonicalMixJSON,
  hashMix,
  liftV1,
  lowerToV1,
  upgradeAnyScene,
} from "./mix";
import { SceneSchema } from "./model";

const scenesDir = join(import.meta.dir, "../../../tests/fixtures/scenes");
const { _raw: raw, ...hashes } = JSON.parse(
  readFileSync(join(scenesDir, "hashes.json"), "utf8"),
) as { _raw: Record<string, string> } & Record<
  string,
  { bytes: number; hash: string }
>;

const canonicalFiles = Object.keys(hashes).sort();
const read = (file: string) => readFileSync(join(scenesDir, file), "utf8");

test("the fixture manifest lists 9 rain presets and 12 hand-made scenes", () => {
  expect(canonicalFiles).toHaveLength(21);
  expect(
    readdirSync(scenesDir)
      .filter((file) => file.endsWith(".json") && file !== "hashes.json")
      .sort(),
  ).toEqual(canonicalFiles);
  expect(
    canonicalFiles.filter((file) => !file.startsWith("hand-")),
  ).toHaveLength(9);
  expect(
    canonicalFiles.filter((file) => file.startsWith("hand-")),
  ).toHaveLength(12);
});

for (const file of canonicalFiles) {
  test(`v2 layer keeps the v1 fixture: ${file}`, () => {
    const text = read(file);
    const mix = upgradeAnyScene(text);
    expect(canonicalMixJSON(mix)).toBe(text);
    expect({ hash: hashMix(mix), bytes: Buffer.byteLength(text) }).toEqual(
      hashes[file],
    );
    const scene = SceneSchema.parse(JSON.parse(text));
    expect(lowerToV1(liftV1(scene))).toEqual(scene);
  });
}

for (const [id, preset] of Object.entries(PRESETS)) {
  test(`rain preset is v1-form invariant: ${id}`, () => {
    const file = `${id}.json`;
    expect(canonicalMixJSON(liftV1(preset))).toBe(read(file));
    expect(hashMix(liftV1(preset))).toBe(hashes[file]?.hash ?? "");
    expect(lowerToV1(liftV1(preset))).toEqual(preset);
  });
}

for (const [file, canonical] of Object.entries(raw)) {
  test(`raw scene upgrades through upgradeAnyScene: ${file}`, () => {
    expect(canonicalFiles).toContain(canonical);
    expect(canonicalMixJSON(upgradeAnyScene(read(file)))).toBe(read(canonical));
  });
}
