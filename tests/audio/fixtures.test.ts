// Verifies canonical v1 scene files and byte-exact rain renders.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  canonicalSceneJSON,
  hashScene,
  PRESETS,
  SceneSchema,
  upgradeScene,
} from "../../packages/scene/src/index";
import {
  type AudioHashes,
  fixturesDir,
  listScenes,
  renderHashes,
} from "../../tools/make-fixtures";

const scenesDir = join(fixturesDir, "scenes");
const { _raw: raw, ...hashes } = JSON.parse(
  readFileSync(join(scenesDir, "hashes.json"), "utf8"),
) as { _raw: Record<string, string> } & Record<
  string,
  { bytes: number; hash: string }
>;
const { _meta, ...audio } = JSON.parse(
  readFileSync(join(fixturesDir, "audio-hashes.json"), "utf8"),
) as { _meta: unknown } & Record<string, AudioHashes>;

const canonicalFiles = Object.keys(hashes).sort();
const readScene = (file: string) => readFileSync(join(scenesDir, file), "utf8");

test("scene and audio manifests cover the fixture files", () => {
  expect(Object.keys(listScenes()).sort()).toEqual(canonicalFiles);
  expect(Object.keys(audio).sort()).toEqual(canonicalFiles);
  expect(
    readdirSync(scenesDir)
      .filter((file) => file.endsWith(".json") && file !== "hashes.json")
      .sort(),
  ).toEqual(canonicalFiles);
  expect(readdirSync(join(scenesDir, "raw")).sort()).toEqual(
    Object.keys(raw)
      .map((file) => file.replace(/^raw\//, ""))
      .sort(),
  );
});

for (const file of canonicalFiles) {
  test(`canonical scene and hash: ${file}`, () => {
    const text = readScene(file);
    const scene = SceneSchema.parse(JSON.parse(text));
    expect(canonicalSceneJSON(scene)).toBe(text);
    expect({ hash: hashScene(scene), bytes: Buffer.byteLength(text) }).toEqual(
      hashes[file],
    );
  });

  test(`rain byte identity: ${file}`, () => {
    const scene = SceneSchema.parse(JSON.parse(readScene(file)));
    expect(renderHashes(scene)).toEqual(audio[file]);
  });
}

for (const [id, preset] of Object.entries(PRESETS)) {
  test(`preset canonical scene: ${id}`, () => {
    expect(readScene(`${id}.json`)).toBe(canonicalSceneJSON(preset));
  });
}

for (const [file, canonical] of Object.entries(raw)) {
  test(`raw scene upgrades: ${file}`, () => {
    expect(canonicalFiles).toContain(canonical);
    expect(canonicalSceneJSON(upgradeScene(readScene(file)))).toBe(
      readScene(canonical),
    );
  });
}

test("a standalone two-second render matches the ten-second prefix", () => {
  const scene = PRESETS["window-storm"];
  expect(renderHashes(scene, ["2s"])["2s"]).toBe(renderHashes(scene)["2s"]);
});
