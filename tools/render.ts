// Command-line rendering of a scene or preset to a stereo WAV.
import { readFileSync, writeFileSync } from "node:fs";
import { surfaces } from "../packages/engine/src/drops/physics";
import {
  Engine,
  type EngineOptions,
  writeWav,
} from "../packages/engine/src/index";
import {
  clampScene,
  createDefaultScene,
  getPreset,
  PARAMS,
  type Parameter,
  SceneSchema,
} from "../packages/scene/src/index";
import { centroid, levels } from "./audio-analysis";

type RenderOptions = {
  source: string;
  solo?: EngineOptions["solo"];
  seconds: number;
  rate: number;
  seed?: number;
  quality: NonNullable<EngineOptions["quality"]>;
  out: string;
  overrides: string[];
  distances: number[];
  times: number[];
  thunderSeed: number;
};

function numeric(raw: string, flag: string): number {
  const value = Number(raw);
  if (!raw.trim() || !Number.isFinite(value))
    throw new Error(`Invalid value for ${flag}`);
  return value;
}

function parseArgs([source, ...args]: string[]): RenderOptions {
  if (!source || source.startsWith("--"))
    throw new Error("Expected a preset ID or scene path");
  const options: RenderOptions = {
    source,
    seconds: 0,
    rate: 48000,
    quality: 2,
    out: "rain.wav",
    overrides: [],
    distances: [],
    times: [1],
    thunderSeed: 1,
  };
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--"))
      throw new Error(`Missing value for ${flag}`);
    switch (flag) {
      case "--thunder":
        options.distances = value.split(",").map((v) => numeric(v, flag));
        break;
      case "--thunder-at":
        options.times = value.split(",").map((v) => numeric(v, flag));
        break;
      case "--thunder-seed":
        options.thunderSeed = numeric(value, flag);
        break;
      case "--sec":
        options.seconds = numeric(value, flag);
        break;
      case "--rate":
        options.rate = numeric(value, flag);
        break;
      case "--seed":
        options.seed = numeric(value, flag);
        if (
          !Number.isInteger(options.seed) ||
          options.seed < 0 ||
          options.seed > 0xffffffff
        )
          throw new Error("Expected a uint32 seed");
        break;
      case "--quality": {
        const quality = numeric(value, flag);
        if (quality !== 0 && quality !== 1 && quality !== 2)
          throw new Error("Quality must be 0, 1, or 2");
        options.quality = quality;
        break;
      }
      case "--solo": {
        const solo =
          value === "ground" || value === "wind"
            ? value
            : surfaces.find((name) => name === value);
        if (!solo) throw new Error("Unknown solo surface");
        options.solo = solo;
        break;
      }
      case "--out":
        options.out = value;
        break;
      case "--set":
        options.overrides.push(value);
        break;
      default:
        throw new Error(`Unknown flag ${flag}`);
    }
  }
  if (
    !Number.isInteger(options.rate) ||
    options.rate <= 0 ||
    options.rate > 0x3fffffff
  )
    throw new Error("Invalid sample rate");
  const frames = Math.round(options.seconds * options.rate);
  if (frames < 1 || frames * 4 > 0xffffffff - 36)
    throw new Error("Expected a positive duration that fits in a PCM WAV");
  return options;
}

function render(options: RenderOptions): void {
  const preset =
    options.source === "default"
      ? createDefaultScene(options.seed ?? 1)
      : getPreset(options.source);
  let input: unknown = preset;
  if (!preset) {
    input = JSON.parse(readFileSync(options.source, "utf8"));
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new Error("Expected a scene JSON object");
  }
  const parsed = SceneSchema.safeParse(input);
  const scene = parsed.success ? parsed.data : clampScene(input);
  for (const assignment of options.overrides) {
    const match = /^([a-z]+)\.([a-zA-Z]+)=(.+)$/.exec(assignment);
    if (!match)
      throw new Error(`Expected group.parameter=value: ${assignment}`);
    const [, group, key, value] = match;
    const groups = PARAMS as Record<string, unknown>;
    const entry = Object.hasOwn(groups, group) ? groups[group] : undefined;
    const parameters =
      entry && group !== "seed"
        ? (entry as Record<string, Parameter>)
        : undefined;
    if (!parameters || !Object.hasOwn(parameters, key))
      throw new Error(`Unknown parameter ${group}.${key}`);
    const param = parameters[key];
    let setting: number | boolean | string = value;
    if (param.kind === "number") setting = numeric(value, "--set");
    if (param.kind === "boolean") {
      if (value !== "true" && value !== "false")
        throw new Error(`Expected true or false for ${group}.${key}`);
      setting = value === "true";
    }
    if (param.kind === "choice" && !param.values.includes(value))
      throw new Error(`Invalid choice for ${group}.${key}`);
    const target = (scene as Record<string, unknown>)[group] as Record<
      string,
      unknown
    >;
    target[key] = setting;
  }
  const normalized = clampScene(scene);
  const engine = new Engine({
    sampleRate: options.rate,
    seed: options.seed ?? normalized.seed,
    quality: options.quality,
    solo: options.solo,
  });
  engine.setScene(normalized, 0);
  if (
    options.distances.length > 16 ||
    (options.times.length !== 1 &&
      options.times.length !== options.distances.length)
  )
    throw new Error("Expected up to 16 distances and matching flash times");
  for (const [index, distance] of options.distances.entries()) {
    const time = options.times[index] ?? options.times[0];
    if (distance < 0.1 || distance > 40 || time < 0)
      throw new Error("Expected 0.1–40 km and nonnegative flash times");
    engine.setParams({ thunder: { distance, spread: 0 } });
    engine.triggerStrike(
      {
        u: 0,
        z: 0,
        beta: 0.65,
        bearing: 0.25,
        strokes: 1,
        seed: options.thunderSeed + index,
      },
      time,
    );
  }
  const frames = Math.round(options.seconds * options.rate);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const start = performance.now();
  engine.render(left, right, frames);
  const elapsed = (performance.now() - start) / 1000;
  const duration = frames / options.rate;
  const stats = levels(left, right);
  writeFileSync(options.out, writeWav(left, right, options.rate));
  console.log(
    `${options.out} | ${duration.toFixed(3)} s | RMS ${stats.rms.toFixed(2)} dBFS | peak ${stats.peak.toFixed(2)} dBFS | crest ${stats.crest.toFixed(2)} dB | centroid ${centroid(left, right, options.rate).toFixed(0)} Hz | ${(duration / elapsed).toFixed(1)}x real time`,
  );
}

if (import.meta.main) {
  try {
    render(parseArgs(Bun.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    console.error(
      "Usage: bun run render <preset-id | scene.json> --sec N [--seed N] [--rate 48000] [--out file.wav] [--quality 0|1|2] [--solo surface|ground|wind] [--thunder km[,km] --thunder-at sec[,sec] --thunder-seed N] [--set rain.intensity=0.8 ...]",
    );
    process.exitCode = 1;
  }
}
