// Stereo listening samples and reference measurements for the modal surfaces and gutter.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { surfaces } from "../packages/engine/src/drops/physics";
import {
  Engine,
  type EngineOptions,
  writeWav,
} from "../packages/engine/src/index";
import {
  createDefaultScene,
  PRESETS,
  type Scene,
} from "../packages/scene/src/index";
import { centroid, levels } from "./audio-analysis";

const root =
  process.env.NAMELESS_PROJECT_OUT ??
  join(homedir(), ".nameless/workspace/by-project/hold-please");
const dir = join(root, "hold-please-audio", "J3b");
mkdirSync(dir, { recursive: true });
const rate = 48000;
const report = [
  "Stereo PCM16, 48 kHz. RMS and peak in dBFS. Centroids use stereo FFT power. Built and tested, unheard.",
];

function render(
  name: string,
  scene: Scene,
  seconds: number,
  save: boolean,
  solo?: EngineOptions["solo"],
  strike = false,
) {
  const engine = new Engine({ sampleRate: rate, seed: scene.seed, solo });
  engine.setScene(scene, 0);
  if (strike)
    engine.triggerStrike(
      { u: 0, z: 0, beta: 0.65, bearing: 0.25, strokes: 1, seed: scene.seed },
      1,
    );
  const left = new Float32Array(seconds * rate);
  const right = new Float32Array(left.length);
  engine.render(left, right, left.length);
  const stats = levels(left, right);
  if (!Number.isFinite(stats.rms) || !(stats.peak < -1))
    throw new Error(`${name} has invalid levels: ${JSON.stringify(stats)}`);
  if (save)
    writeFileSync(join(dir, `${name}.wav`), writeWav(left, right, rate));
  const result = `${name} | ${seconds}s | RMS ${stats.rms.toFixed(2)} | peak ${stats.peak.toFixed(2)} | centroid ${centroid(left, right, rate).toFixed(0)} Hz`;
  console.log(result);
  report.push(result);
}

const reference = createDefaultScene(1);
reference.rain.distance = 0;
reference.rain.closeness = 20 / (4 + 90 * 0.5 ** 1.6);
report.push(
  "Solo sweeps use seed 1 and fixed closeness for 20 drops/s at intensity 0.5, distance 0. Gutter uses its own drip scheduler.",
);
for (const solo of [
  "window",
  "metal",
  "canvas",
  "umbrella",
  "wood",
  "gutter",
] as const) {
  for (const i of [0.2, 0.5, 0.9]) {
    reference.rain.intensity = i;
    render(`solo-${solo}-i${i * 100}`, reference, 20, true, solo);
  }
  reference.rain.intensity = 0.5;
  render(`reference-${solo}`, reference, 30, false, solo);
}
report.push(
  "Native presets use their authored values. All-on samples set all nine surface weights to 1 and schedule one strike at 1 s using preset thunder and temperature controls.",
);
render("default", createDefaultScene(1), 30, false);
for (const [id, preset] of Object.entries(PRESETS)) {
  render(id, preset, 30, false);
  const scene = structuredClone(preset);
  for (const name of surfaces) scene.surfaces[name] = 1;
  render(`${id}-all-on`, scene, 30, true, undefined, true);
}
writeFileSync(join(dir, "README.txt"), `${report.join("\n")}\n`);
console.log(dir);
