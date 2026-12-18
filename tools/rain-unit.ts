// Engine cost per rendered second of each rain preset, and the rainUnit.
// rainUnit is the median of the nine per-preset costs (ms of thread CPU per
// rendered second, quality 2, 48 kHz, block 128). It is machine-dependent:
// compare costs only as multiples of a rainUnit measured in the same run, so
// later jobs must measure rain and fire together. Run `bun tools/rain-unit.ts
// [--runs 3] [--seconds 20] [--json] [--write]`; --write updates
// tests/fixtures/rain-unit.json.
import { writeFileSync } from "node:fs";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { join } from "node:path";
import { Engine } from "../packages/engine/src/index";
import { PRESETS } from "../packages/scene/src/index";

const sampleRate = 48000;
const block = 128;
const warmupBlocks = 2048;
const quality = 2;
export const rainUnitFile = join(
  import.meta.dir,
  "../tests/fixtures/rain-unit.json",
);

export type RainUnitRun = {
  perPreset: Record<string, number>;
  rainUnit: number;
};
export type RainUnitResult = {
  runs: RainUnitRun[];
  medianRainUnit: number;
  machine: ReturnType<typeof machineDescription>;
};

export function machineDescription() {
  const cpu = cpus();
  return {
    os: `${platform()} ${release()}`,
    arch: arch(),
    cpuModel: cpu[0]?.model ?? "unknown",
    cores: cpu.length,
    memoryGiB: Math.round((totalmem() / 2 ** 30) * 10) / 10,
    bunVersion: Bun.version,
    jsEngine: "JavaScriptCore",
  };
}

/** Converts a cost in ms per rendered second to multiples of one rainUnit. */
export function inRainUnits(msPerSec: number, rainUnit: number): number {
  return msPerSec / rainUnit;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const maxSeconds = 3600;

/** Throws a RangeError for run counts and durations the bench cannot measure. */
export function validateRainUnitOptions(seconds: number, runs: number) {
  if (!Number.isSafeInteger(runs) || runs < 1)
    throw new RangeError(`runs must be a positive safe integer, got ${runs}`);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > maxSeconds)
    throw new RangeError(
      `seconds must be a positive number of at most ${maxSeconds}, got ${seconds}`,
    );
  const blocks = Math.ceil((seconds * sampleRate) / block);
  if (!Number.isSafeInteger(blocks) || blocks < 1)
    throw new RangeError(`seconds ${seconds} gives no whole render block`);
}

function measurePreset(
  scene: (typeof PRESETS)[keyof typeof PRESETS],
  seconds: number,
): number {
  const left = new Float32Array(block);
  const right = new Float32Array(block);
  const engine = new Engine({ sampleRate, seed: scene.seed, quality });
  engine.setScene(scene, 0);
  for (let i = 0; i < warmupBlocks; i++) engine.render(left, right, block);
  const blocks = Math.ceil((seconds * sampleRate) / block);
  const before = process.threadCpuUsage();
  for (let i = 0; i < blocks; i++) engine.render(left, right, block);
  const cpu = process.threadCpuUsage(before);
  const rendered = (blocks * block) / sampleRate;
  return (cpu.user + cpu.system) / 1000 / rendered;
}

export function measureRainUnit(
  options: { seconds?: number; runs?: number } = {},
): RainUnitResult {
  const { seconds = 20, runs = 3 } = options;
  validateRainUnitOptions(seconds, runs);
  const results: RainUnitRun[] = [];
  for (let run = 0; run < runs; run++) {
    const perPreset: Record<string, number> = {};
    for (const [id, scene] of Object.entries(PRESETS))
      perPreset[id] = measurePreset(scene, seconds);
    results.push({ perPreset, rainUnit: median(Object.values(perPreset)) });
  }
  return {
    runs: results,
    medianRainUnit: median(results.map((r) => r.rainUnit)),
    machine: machineDescription(),
  };
}

function argument(name: string, fallback: number): number {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  const raw = process.argv[index + 1];
  const value = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  if (!Number.isFinite(value) || value <= 0)
    throw new Error(`${name} needs a positive number, got ${raw ?? "nothing"}`);
  return value;
}

if (import.meta.main) {
  let runs: number;
  let seconds: number;
  try {
    runs = argument("--runs", 3);
    seconds = argument("--seconds", 20);
    validateRainUnitOptions(seconds, runs);
  } catch (error) {
    console.error(`rain-unit: ${(error as Error).message}`);
    process.exit(2);
  }
  const result = measureRainUnit({ runs, seconds });
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    result.runs.forEach((run, i) => {
      console.log(`run ${i + 1}`);
      for (const [id, ms] of Object.entries(run.perPreset))
        console.log(`  ${id.padEnd(24)} ${ms.toFixed(3)} ms CPU / s`);
      console.log(`  rainUnit ${run.rainUnit.toFixed(3)} ms CPU / s`);
    });
    console.log(
      `median rainUnit ${result.medianRainUnit.toFixed(3)} ms CPU / s`,
    );
    console.log(JSON.stringify(result.machine));
  }
  if (process.argv.includes("--write")) {
    writeFileSync(
      rainUnitFile,
      `${JSON.stringify({ quality, sampleRate, block, seconds, ...result }, null, 2)}\n`,
    );
    console.error(`wrote ${rainUnitFile}`);
  }
}
