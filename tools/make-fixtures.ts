// Generates and checks the v1 canonical scene and rain audio fixtures.
// scenes/hashes.json maps canonical filenames to their hash and UTF-8 byte
// count. _raw maps input paths relative to scenes/ to their canonical outputs.
// Canonical scene files contain exactly the canonical JSON, with no newline.
// Audio hashes cover planar little-endian Float32 PCM (left then right), with
// no director timeline. Float-exact hashes are only guaranteed on the same
// JS engine and CI runner platform. All scenes use both 2 s and 10 s.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { endianness } from "node:os";
import { dirname, join } from "node:path";
import { Engine } from "../packages/engine/src/index";
import {
  canonicalSceneJSON,
  hashScene,
  PARAMS,
  type Parameter,
  PRESETS,
  type Scene,
  SceneSchema,
  upgradeScene,
} from "../packages/scene/src/index";

export const fixturesDir = join(import.meta.dir, "../tests/fixtures");
const sampleRate = 48000;
const block = 128;
const durations = ["2s", "10s"] as const;
type Duration = (typeof durations)[number];
export type AudioHashes = Partial<Record<Duration, string>>;

const rawScene = {
  v: 0,
  name: "Old defaults",
  seed: 42,
  rain: { intensity: 0.3 },
  surfaces: { water: 0.7 },
};
const rawFile = "raw/old-defaults.json";
const upgradedFile = "hand-old-defaults.json";

function extreme(name: string, bound: "min" | "max"): Scene {
  const { seed, ...groups } = PARAMS;
  const values = Object.fromEntries(
    Object.entries(groups).map(([group, params]) => [
      group,
      Object.fromEntries(
        Object.entries<Parameter>(params).map(([key, param]) => {
          switch (param.kind) {
            case "number":
              return [key, param[bound]];
            case "choice":
              return [
                key,
                bound === "min" ? param.values[0] : param.values.at(-1),
              ];
            case "boolean":
              return [key, bound === "max"];
            default:
              throw new Error(`Unknown parameter kind for ${group}.${key}`);
          }
        }),
      ),
    ]),
  );
  return SceneSchema.parse(
    upgradeScene({ ...values, v: 1, name, seed: seed[bound] }),
  );
}

export function listScenes(): Record<string, Scene> {
  const hand: Record<string, Scene> = {
    "hand-min.json": extreme("Minimum parameters", "min"),
    "hand-max.json": extreme("Maximum parameters", "max"),
    [upgradedFile]: SceneSchema.parse(upgradeScene(rawScene)),
    ...Object.fromEntries(
      PARAMS.env.space.values.map((space) => [
        `hand-space-${space}.json`,
        SceneSchema.parse(
          upgradeScene({
            v: 1,
            seed: 42,
            name: `Space: ${space}`,
            env: { space },
          }),
        ),
      ]),
    ),
    "hand-thunder-on.json": SceneSchema.parse(
      upgradeScene({
        v: 1,
        seed: 42,
        name: "雨の夜 ⛈️",
        thunder: { rate: 12 },
      }),
    ),
    "hand-thunder-off.json": SceneSchema.parse(
      upgradeScene({
        v: 1,
        seed: 42,
        name: 'Rain at "home" \\ '.padEnd(60, "."),
        thunder: { rate: 0 },
      }),
    ),
  };
  return {
    ...Object.fromEntries(
      Object.entries(PRESETS).map(([id, scene]) => [`${id}.json`, scene]),
    ),
    ...hand,
  };
}

export function renderHashes(
  scene: Scene,
  requested: readonly Duration[] = durations,
): AudioHashes {
  const frames = requested.includes("10s") ? 10 * sampleRate : 2 * sampleRate;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const engine = new Engine({ sampleRate, seed: scene.seed });
  engine.setScene(scene, 0);
  for (let offset = 0; offset < frames; offset += block) {
    engine.render(
      left.subarray(offset, offset + block),
      right.subarray(offset, offset + block),
      block,
    );
  }

  return Object.fromEntries(
    requested.map((duration) => {
      const count = Number.parseInt(duration, 10) * sampleRate;
      return [
        duration,
        new Bun.CryptoHasher("sha256")
          .update(pcmBytes(left.subarray(0, count)))
          .update(pcmBytes(right.subarray(0, count)))
          .digest("hex"),
      ];
    }),
  );
}

function pcmBytes(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(
    samples.buffer,
    samples.byteOffset,
    samples.byteLength,
  );
  if (endianness() === "LE") return bytes;
  return Buffer.from(bytes).swap32();
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function generateFiles(): Map<string, string> {
  const files = new Map<string, string>();
  const hashes: Record<string, { bytes: number; hash: string }> = {};
  const audio: Record<string, AudioHashes> = {};
  for (const [file, scene] of Object.entries(listScenes())) {
    const canonical = canonicalSceneJSON(scene);
    files.set(`scenes/${file}`, canonical);
    hashes[file] = {
      hash: hashScene(scene),
      bytes: Buffer.byteLength(canonical),
    };
    audio[file] = renderHashes(scene);
  }

  files.set(`scenes/${rawFile}`, json(rawScene));
  files.set(
    "scenes/hashes.json",
    json({ ...hashes, _raw: { [rawFile]: upgradedFile } }),
  );
  files.set(
    "audio-hashes.json",
    json({
      _meta: {
        platform: process.platform,
        arch: process.arch,
        bunVersion: Bun.version,
        jsEngine: "JavaScriptCore",
        note: "float-exact; only guaranteed on the same JS engine and CI runner platform",
        engineEntry:
          "new Engine({sampleRate, seed}); setScene(scene, 0); render(l, r, 128)",
        sampleRate,
        block,
        format: "sha256 of planar little-endian float32 PCM (left then right)",
      },
      ...audio,
    }),
  );
  return files;
}

async function main(check: boolean) {
  const files = generateFiles();
  const differences: string[] = [];
  for (const [file, content] of files) {
    const path = join(fixturesDir, file);
    if (!check) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
      continue;
    }

    try {
      if (!(await readFile(path)).equals(Buffer.from(content))) {
        differences.push(`changed ${file}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      differences.push(`missing ${file}`);
    }
  }

  if (check) {
    const sceneFiles = await readdir(join(fixturesDir, "scenes"), {
      recursive: true,
      withFileTypes: true,
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const entry of sceneFiles) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const file = join(entry.parentPath, entry.name).slice(
        fixturesDir.length + 1,
      );
      if (!files.has(file)) differences.push(`unexpected ${file}`);
    }
    if (differences.length > 0) {
      console.error(differences.join("\n"));
      process.exitCode = 1;
    } else {
      console.log(`${files.size} fixture files match`);
    }
  }
}

if (import.meta.main) await main(process.argv.includes("--check"));
