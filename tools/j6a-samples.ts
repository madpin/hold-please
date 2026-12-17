// Storm profile listening samples and minute-by-minute measurements.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  Engine,
  type EngineEvent,
  writeWav,
} from "../packages/engine/src/index";
import {
  createDefaultScene,
  director,
  directorSlice,
  type Scene,
  type TimelineChunk,
} from "../packages/scene/src/index";

const dir = process.env.NAMELESS_PROJECT_OUT
  ? join(process.env.NAMELESS_PROJECT_OUT, "hold-please-audio", "J6a")
  : resolve(import.meta.dir, "../../hold-please-audio-J6a");
const profiles = [
  "static",
  "building",
  "passing",
  "random",
  "passing-loop",
] as const;
const seconds = 600;
const rate = 24000;

function makeEngine(scene: Scene, chunk: TimelineChunk, sampleRate: number) {
  const engine = new Engine({ sampleRate, seed: scene.seed });
  engine.setScene(scene, 0);
  engine.pushTimeline(chunk);
  return engine;
}

function renderProfile(profile: (typeof profiles)[number]) {
  const scene = createDefaultScene(42);
  scene.rain.intensity = 0.5;
  scene.thunder.rate = 2;
  scene.director.windCoupling = scene.wind.gustiness = 0.5;
  scene.director.arcMin = 5;
  scene.director.evolution = profile === "passing-loop" ? "passing" : profile;
  scene.director.loop = profile === "passing-loop";
  const chunk = director(directorSlice(scene), 0, seconds);
  const engine = makeEngine(scene, chunk, rate);
  const mono = new Float32Array(rate * seconds);
  const left = new Float32Array(4096);
  const right = new Float32Array(left.length);
  const energy = new Float64Array(seconds);
  const events: EngineEvent[] = [];
  let strikes = 0,
    gusts = 0,
    peak = 0;
  for (let frame = 0; frame < mono.length; frame += left.length) {
    const count = Math.min(left.length, mono.length - frame);
    engine.render(left, right, count);
    engine.drainEvents(events);
    for (const event of events) {
      if (event.type === "lightning") strikes++;
      if (event.type === "gust") gusts++;
    }
    events.length = 0;
    for (let i = 0; i < count; i++) {
      const sample = (left[i] + right[i]) * 0.5;
      mono[frame + i] = sample;
      energy[Math.floor((frame + i) / rate)] += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
    }
  }
  if (!(peak < 10 ** (-1 / 20)))
    throw new Error(`Invalid mono peak for ${profile}`);
  writeFileSync(join(dir, `${profile}-10min.wav`), writeWav(mono, null, rate));

  let loudest = 0,
    maxEnergy = 0;
  const minuteRms: string[] = [];
  for (let start = 0; start <= seconds - 60; start++) {
    const sum = energy.subarray(start, start + 60).reduce((a, b) => a + b, 0);
    if (sum > maxEnergy) {
      maxEnergy = sum;
      loudest = start;
    }
    if (start % 60 === 0)
      minuteRms.push((10 * Math.log10(sum / (rate * 60))).toFixed(2));
  }
  const stereoRate = 48000;
  const stereo = makeEngine(scene, chunk, stereoRate);
  // Replay the lead-in to retain all active voices and reverb tails at the cut.
  for (let frame = 0; frame < loudest * stereoRate; frame += left.length)
    stereo.render(
      left,
      right,
      Math.min(left.length, loudest * stereoRate - frame),
    );
  const l = new Float32Array(60 * stereoRate),
    r = new Float32Array(l.length);
  stereo.render(l, r, l.length);
  for (let i = 0; i < l.length; i++) {
    if (!(Math.max(Math.abs(l[i]), Math.abs(r[i])) < 10 ** (-1 / 20)))
      throw new Error(`Invalid stereo peak for ${profile}`);
  }
  writeFileSync(
    join(dir, `${profile}-loudest-60s.wav`),
    writeWav(l, r, stereoRate),
  );
  const points = chunk.curves.intensity?.filter(
    ([t]) => t >= 0 && t <= seconds,
  );
  if (!points?.length) throw new Error("Missing storm intensity curve");
  const values = points.map(([, value]) => value);
  let area = 0;
  for (let i = 1; i < points.length; i++)
    area +=
      (points[i][0] - points[i - 1][0]) * (values[i] + values[i - 1]) * 0.5;
  return `| ${profile} | ${(area / seconds).toFixed(3)} | ${Math.min(...values).toFixed(3)} | ${Math.max(...values).toFixed(3)} | ${minuteRms.join(", ")} | ${(20 * Math.log10(peak)).toFixed(2)} | ${strikes} | ${gusts} | ${loudest} |`;
}

mkdirSync(dir, { recursive: true });
const summary = [
  "# Storm profiles",
  "",
  "Audio quality: built and tested, unheard.",
  "",
  "Seed 42, intensity 0.5, thunder rate 2/min, wind coupling and gustiness 0.5, five-minute arc. Levels describe the 24 kHz mono downmix. Each 48 kHz stereo excerpt covers the loudest 60 seconds by mono RMS, searched at one-second intervals.",
  "",
  "| Profile | Mean m | Min m | Max m | Minute RMS, 1–10 (dBFS) | Peak (dBFS) | Strikes | Gusts | Excerpt start (s) |",
  "| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |",
];
for (const profile of profiles) {
  const row = renderProfile(profile);
  summary.push(row);
  console.info(row);
}
writeFileSync(join(dir, "summary.md"), `${summary.join("\n")}\n`);
console.info(dir);
