// Stereo listening samples and reference measurements for the wind, listeners and acoustic spaces.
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

import { indoorWindowLevel, responseErrors } from "./environment-analysis";
import { benchmarkFullScene, componentTimings } from "./j4c-benchmark";
import { measureReverb } from "./reverb-analysis";

const root =
  process.env.NAMELESS_PROJECT_OUT ??
  join(homedir(), ".nameless/workspace/by-project/hold-please");
const dir = join(root, "hold-please-audio", "J4c");
mkdirSync(dir, { recursive: true });
const rate = 48000;
const cpu = [
  benchmarkFullScene().report,
  benchmarkFullScene(true).report,
  ...componentTimings(),
];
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
  return stats;
}

const reference = createDefaultScene(1);
for (const [name, speed, gustiness] of [
  ["calm", 0.1, 0.1],
  ["breezy", 0.35, 0.4],
  ["stormy", 0.8, 0.9],
] as const) {
  render(
    `wind-${name}`,
    { ...reference, wind: { ...reference.wind, speed, gustiness } },
    20,
    true,
    "wind",
  );
}
reference.thunder.distance = 2;
reference.thunder.spread = 0;
for (const listener of ["open", "porch", "indoors", "car", "tent"] as const) {
  render(
    `listener-${listener}`,
    { ...reference, env: { ...reference.env, listener } },
    30,
    true,
    undefined,
    true,
  );
  const errors = responseErrors(listener);
  report.push(
    listener +
      " maximum rain/thunder response error (dB): " +
      errors.rain.toPrecision(4) +
      " / " +
      errors.thunder.toPrecision(4),
  );
}
for (const space of [
  "field",
  "street",
  "forest",
  "room",
  "car",
  "none",
] as const) {
  render(
    `space-${space}`,
    { ...reference, env: { ...reference.env, space } },
    20,
    true,
  );
  report.push(
    `${space} measured RT60 (seconds): ${measureReverb(space).rt60.toFixed(4)}`,
  );
}
report.push(
  "Indoor default window contribution (dBFS): " +
    indoorWindowLevel().toFixed(2),
);
report.push(
  "Native presets use authored settings. All-on samples enable all nine surfaces and schedule a strike at 1 s.",
);
render("default", createDefaultScene(1), 30, false);
for (const [id, preset] of Object.entries(PRESETS)) {
  const native = render(id, preset, 30, false);
  const scene = structuredClone(preset);
  for (const name of surfaces) scene.surfaces[name] = 1;
  const full = render(`${id}-all-on`, scene, 30, true, undefined, true);
  if ([native, full].some(({ rms }) => rms < -26 || rms > -16))
    throw new Error(`Preset loudness outside range: ${id}`);
}
report.push(...cpu);
writeFileSync(join(dir, "README.txt"), `${report.join("\n")}\n`);
console.log(dir);
