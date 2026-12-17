// Opus encode throughput for deterministic stereo noise.
import { createOpusEncoder, OPUS_FRAME_SAMPLES } from "../src/stream/opus";

const seconds = Number(process.argv[2] ?? 60);
if (!Number.isSafeInteger(seconds) || seconds < 1)
  throw new Error("Usage: bun apps/server/scripts/opus-bench.ts [seconds]");

let state = 0x7539ab1e;
const corpus = Array.from({ length: 250 }, () =>
  Int16Array.from({ length: OPUS_FRAME_SAMPLES * 2 }, () => {
    state = Math.imul(state, 1664525) + 1013904223;
    return (state >>> 18) - 8192;
  }),
);

for (const name of ["@evan/opus", "opusscript"] as const) {
  const encoder = createOpusEncoder(
    name === "opusscript"
      ? () => {
          throw new Error("Exercise fallback");
        }
      : undefined,
  );
  try {
    if (encoder.backend !== name)
      throw new Error(`Expected ${name} but got ${encoder.backend}`);
    for (const pcm of corpus) encoder.encode(pcm);
    let bytes = 0;
    const start = performance.now();
    const usage = process.cpuUsage();
    for (let i = 0; i < seconds * 50; i++)
      bytes += encoder.encode(corpus[i % corpus.length]).byteLength;
    const elapsed = (performance.now() - start) / 1000;
    const cpu = process.cpuUsage(usage);
    console.log(
      `${name}: ${seconds}s audio, ${elapsed.toFixed(3)}s wall, ${(seconds / elapsed).toFixed(1)}× real time, ${((cpu.user + cpu.system) / (seconds * 1000)).toFixed(2)} ms CPU/audio second, ${((bytes * 8) / (seconds * 1000)).toFixed(1)} kbps`,
    );
  } finally {
    encoder.free();
  }
}
