// Render throughput for default and worst-case rain at both target sample rates.
import { Engine } from "../packages/engine/src/index";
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
