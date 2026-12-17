// Offline render and MP3 throughput for one broadcast.
import { getPreset } from "@hold-please/scene";
import {
  createRenderer,
  SAMPLE_RATE,
  TICK_FRAMES,
} from "../src/stream/renderer";

const seconds = Number(process.argv[2] ?? 120);
const preset = process.argv[3] ?? "window-storm";
const scene = getPreset(preset);
const frames = Math.round(seconds * SAMPLE_RATE);
if (!scene || !Number.isSafeInteger(frames) || frames <= 0) {
  throw new Error(
    "Usage: bun apps/server/scripts/stream-bench.ts [seconds] [preset]",
  );
}
const start = performance.now();
const usage = process.cpuUsage();
const renderer = await createRenderer(scene, scene.seed, 0);
try {
  for (let i = 0; i < frames; i += TICK_FRAMES) {
    renderer.render(Math.min(TICK_FRAMES, frames - i));
  }
} finally {
  renderer.close();
}
const elapsed = (performance.now() - start) / 1000;
const cpu = process.cpuUsage(usage);
const duration = frames / SAMPLE_RATE;
const percent = (cpu.user + cpu.system) / (duration * 10_000);
console.log(
  `${preset}, ${duration}s stereo: ${elapsed.toFixed(2)}s wall, ${(duration / elapsed).toFixed(2)}× real time, ${percent.toFixed(2)}% of one core per live stream`,
);
