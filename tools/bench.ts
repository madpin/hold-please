// Render throughput for default, worst-case and thunder scenes at both target sample rates.
import { Engine, resolveStrike } from "../packages/engine/src/index";
import { createDefaultScene } from "../packages/scene/src/index";

const block = 128;
const seconds = 60;
const left = new Float32Array(block);
const right = new Float32Array(block);
const scene = createDefaultScene(1);
for (const scenario of ["default", "worst"]) {
  if (scenario === "worst") {
    Object.assign(scene.rain, {
      intensity: 1,
      closeness: 1,
      distance: 0,
      dropSize: 0.5,
    });
    Object.assign(scene.surfaces, { water: 1, plants: 1, asphalt: 1 });
  }

  for (const sampleRate of [44100, 48000]) {
    const engine = new Engine({ sampleRate, seed: scene.seed });
    engine.setScene(scene, 0);
    for (let i = 0; i < 2048; i++) engine.render(left, right, block);
    const total = seconds * sampleRate;
    const cpuStart = process.cpuUsage();
    const start = performance.now();
    for (let remaining = total; remaining > 0; remaining -= block) {
      engine.render(left, right, Math.min(block, remaining));
    }
    const ms = performance.now() - start;
    const cpu = process.cpuUsage(cpuStart);
    const cpuPercent = (cpu.user + cpu.system) / (seconds * 10000);
    const msPerBlock = (ms * block) / total;
    const localBudgetMs = (1000 * block) / sampleRate;
    console.log(
      `${scenario} | ${sampleRate} Hz | ${((1000 * seconds) / ms).toFixed(1)}x real time | ${msPerBlock.toFixed(4)} ms/block | ${((100 * msPerBlock) / localBudgetMs).toFixed(2)}% of native block | CPU ${cpuPercent.toFixed(2)}%`,
    );
    if (scenario === "default" && (seconds * 1000) / ms < 40)
      process.exitCode = 1;
  }
}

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
