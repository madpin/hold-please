// Render throughput for the default scene at both target sample rates.
import { Engine } from "../packages/engine/src/index";
import { createDefaultScene } from "../packages/scene/src/index";

const block = 128;
const seconds = 60;
const left = new Float32Array(block);
const right = new Float32Array(block);
const scene = createDefaultScene(1);
const budgetMs = (1000 * block) / 48000;

for (const sampleRate of [44100, 48000]) {
  const engine = new Engine({ sampleRate, seed: scene.seed });
  engine.setScene(scene, 0);
  for (let i = 0; i < 2048; i++) engine.render(left, right, block);
  const total = seconds * sampleRate;
  const start = performance.now();
  for (let remaining = total; remaining > 0; remaining -= block) {
    engine.render(left, right, Math.min(block, remaining));
  }
  const ms = performance.now() - start;
  const msPerBlock = (ms * block) / total;
  const localBudgetMs = (1000 * block) / sampleRate;
  console.log(
    `${sampleRate} Hz | ${((1000 * seconds) / ms).toFixed(1)}x real time | ${msPerBlock.toFixed(4)} ms/block | ${((100 * msPerBlock) / budgetMs).toFixed(2)}% of ${budgetMs.toFixed(2)} ms budget | ${((100 * msPerBlock) / localBudgetMs).toFixed(2)}% of native block`,
  );
}
