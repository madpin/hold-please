// Render throughput for default, worst-case and thunder scenes at both target sample rates.
import { DropBus } from "../packages/engine/src/drops/bus";
import { Engine, resolveStrike } from "../packages/engine/src/index";
import { createDefaultScene } from "../packages/scene/src/index";

const block = 128;
const seconds = 60;
const left = new Float32Array(block);
const right = new Float32Array(block);
const scene = createDefaultScene(1);
for (const scenario of ["default", "all surfaces"]) {
  if (scenario === "all surfaces") {
    Object.assign(scene.rain, {
      intensity: 1,
      closeness: 1,
      distance: 0,
      dropSize: 0.5,
    });
    for (const name of Object.keys(
      scene.surfaces,
    ) as (keyof typeof scene.surfaces)[])
      scene.surfaces[name] = 1;
  }

  for (const sampleRate of [44100, 48000]) {
    const engine = new Engine({ sampleRate, seed: scene.seed });
    engine.setScene(scene, 0);
    for (let i = 0; i < 2048; i++) engine.render(left, right, block);
    const blocks = Math.ceil((seconds * sampleRate) / block);
    const start = performance.now();
    for (let i = 0; i < blocks; i++) engine.render(left, right, block);
    const ms = performance.now() - start;
    const budget = (1000 * block) / sampleRate;
    const speed = (blocks * budget) / ms;

    // Sample thread CPU separately so timer overhead does not inflate throughput.
    let cpuSum = 0;
    let cpuWorst = 0;
    for (let i = 0; i < blocks; i++) {
      const before = process.threadCpuUsage();
      engine.render(left, right, block);
      const cpu = process.threadCpuUsage(before);
      const cpuMs = (cpu.user + cpu.system) / 1000;
      cpuSum += cpuMs;
      cpuWorst = Math.max(cpuWorst, cpuMs);
    }
    const cpuMean = cpuSum / blocks;
    console.log(
      `${scenario} | ${sampleRate} Hz | ${speed.toFixed(1)}x real time | thread CPU mean ${cpuMean.toFixed(4)} ms/block (${((100 * cpuMean) / budget).toFixed(2)}%) | worst ${cpuWorst.toFixed(4)} ms/block (${((100 * cpuWorst) / budget).toFixed(2)}%)`,
    );
    if (speed < (scenario === "default" ? 40 : 30)) process.exitCode = 1;
  }
}

// Compare the largest bank including scheduling, without the bed or master.
const densityTrials = [[], []] as [number[], number[]];
const trialBlocks = 7500;
for (let run = 0; run < 6; run++) {
  for (const setting of [run % 2, 1 - (run % 2)]) {
    const intensity = setting === 0 ? 0.2 : 1;
    const drops = new DropBus(48000, 1, 2, "metal");
    drops.configure({ rain: { closeness: 1 } });
    const cpuStart = process.threadCpuUsage();
    for (let b = 0; b < trialBlocks; b++)
      drops.block(b * block, intensity, 0, 0.7, 1);
    const cpu = process.threadCpuUsage(cpuStart);
    if (run > 0)
      densityTrials[setting].push(
        (cpu.user + cpu.system) / (1000 * trialBlocks),
      );
  }
}
const [sparse, dense] = densityTrials.map(
  (times) => times.sort((a, b) => a - b)[2],
);
const delta = (dense / sparse - 1) * 100;
console.log(
  `metal bank + scheduler | 48000 Hz | intensity 0.2: ${sparse.toFixed(4)} ms/block | 1.0: ${dense.toFixed(4)} ms/block | ${delta.toFixed(1)}% CPU difference (median of 5 trials)`,
);
if (Math.abs(delta) > 15) process.exitCode = 1;

for (const sampleRate of [44100, 48000]) {
  const engine = new Engine({ sampleRate, seed: 1 });
  engine.setScene(scene, 0);
  const settings = {
    ...scene,
    thunder: {
      ...scene.thunder,
      distance: 0.1,
      power: 1,
      roll: 1,
      delayMode: "compressed" as const,
    },
  };
  engine.setScene(settings, 0);
  const candidates = [0, 1, 2].map((i) => ({
    u: 0,
    z: 0,
    beta: 1,
    bearing: i - 1,
    strokes: 1,
    seed: i + 1,
  }));
  const delays = candidates.map((c) =>
    Math.round(resolveStrike(c, settings).delaySec * sampleRate),
  );
  const leadBlocks = Math.ceil(Math.max(...delays) / block);
  let elapsed = 0;
  const repetitions = 400;
  const blocks = Math.floor((0.03 * sampleRate) / block);
  for (let run = 0; run < repetitions; run++) {
    const onset = Math.round(engine.timeSec * sampleRate) + leadBlocks * block;
    for (const [i, c] of candidates.entries())
      engine.triggerStrike(c, (onset - delays[i]) / sampleRate);
    for (let i = 0; i < leadBlocks; i++) engine.render(left, right, block);
    const start = performance.now();
    for (let i = 0; i < blocks; i++) engine.render(left, right, block);
    elapsed += performance.now() - start;
  }
  const ms = elapsed / (blocks * repetitions);
  console.log(
    `${sampleRate} Hz rain + 3 simultaneous crack bursts | ${ms.toFixed(4)} ms/block | ${((ms * sampleRate) / 1280).toFixed(2)}% of native block (thunder design estimate ≤90 ops/sample)`,
  );
}
