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
  const value = index < 0 ? fallback : Number(process.argv[index + 1]);
  if (!Number.isFinite(value) || value <= 0)
    throw new Error(`${name} needs a positive number`);
  return value;
}

if (import.meta.main) {
  const result = measureRainUnit({
    runs: argument("--runs", 3),
    seconds: argument("--seconds", 20),
  });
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
      `${JSON.stringify({ quality, sampleRate, block, seconds: argument("--seconds", 20), ...result }, null, 2)}\n`,
    );
    console.error(`wrote ${rainUnitFile}`);
  }
}
