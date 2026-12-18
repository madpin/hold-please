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
import {
  measureRainUnit,
  validateRainUnitOptions,
} from "../../tools/rain-unit";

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

test("measureRainUnit rejects bad runs and seconds before measuring anything", () => {
  const bad: [number, number][] = [
    [20, 0],
    [20, -1],
    [20, 1.5],
    [20, NaN],
    [20, Infinity],
    [20, Number.MAX_SAFE_INTEGER + 2],
    [0, 3],
    [-5, 3],
    [NaN, 3],
    [Infinity, 3],
    [3601, 3],
  ];
  for (const [seconds, runs] of bad) {
    expect(() => validateRainUnitOptions(seconds, runs)).toThrow(RangeError);
    expect(() => measureRainUnit({ seconds, runs })).toThrow(RangeError);
  }
  expect(() => validateRainUnitOptions(20, 3)).not.toThrow();
  expect(() => validateRainUnitOptions(3600, 1)).not.toThrow();
});

test("the rain-unit CLI rejects bad input with a clear error", () => {
  for (const args of [
    ["--runs", "0"],
    ["--runs", "2.5"],
    ["--runs", "abc"],
    ["--seconds", "-1"],
    ["--seconds"],
    ["--seconds", "999999"],
  ]) {
    const result = Bun.spawnSync(["bun", "tools/rain-unit.ts", ...args], {
      cwd: join(import.meta.dir, "../.."),
    });
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("rain-unit:");
  }
});

test("check-no-wallclock.sh detects every planted wall-clock form", () => {
  const result = Bun.spawnSync(
    ["bash", "scripts/check-no-wallclock.sh", "--self-test"],
    { cwd: join(import.meta.dir, "../..") },
  );
  expect(result.stderr.toString()).toBe("");
  expect(result.stdout.toString()).toContain("self-test ok");
  expect(result.exitCode).toBe(0);
});
