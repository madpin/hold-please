// MP3 startup and scene-position comparison against a saved scene.
import { upgradeScene } from "@hold-please/scene";
import {
  createRenderer,
  SAMPLE_RATE,
  TICK_FRAMES,
} from "../src/stream/renderer";

const base = process.env.BASE_URL;
const id = process.argv[2];
if (!base || !id)
  throw new Error(
    "Usage: BASE_URL=https://host bun apps/server/scripts/handoff-check.ts SCENE_ID",
  );

const response = await fetch(
  new URL(`/api/scenes/${encodeURIComponent(id)}`, base),
  { signal: AbortSignal.timeout(12000) },
);
if (!response.ok) throw new Error(`Saved scene: HTTP ${response.status}`);
const scene = upgradeScene(
  ((await response.json()) as { scene: unknown }).scene,
);
const seconds = 5;
const windowFrames = SAMPLE_RATE / 100;

async function capture(t: number) {
  const url = new URL(`/stream/${encodeURIComponent(id)}?f=mp3&t=${t}`, base);
  const started = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      keepalive: false,
    });
    if (!response.ok || !response.body)
      throw new Error(
        `HTTP ${response.status} (Retry-After: ${response.headers.get("Retry-After")})`,
      );
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let firstMs = 0;
    // 128 kbps CBR, with extra frames for encoder delay and alignment.
    while (bytes < (seconds + 0.1) * 16000) {
      const { done, value } = await reader.read();
      if (done) throw new Error("Stream ended early");
      if (!bytes) firstMs = performance.now() - started;
      chunks.push(value);
      bytes += value.length;
    }
    return { mp3: Buffer.concat(chunks), firstMs };
  } finally {
    controller.abort();
    clearTimeout(timeout);
  }
}

function envelope(samples: Float32Array, start = 0) {
  return Array.from({ length: seconds * 100 }, (_, window) => {
    let squares = 0;
    for (let i = 0; i < windowFrames * 2; i++) {
      const value = samples[(start + window * windowFrames) * 2 + i];
      squares += value * value;
    }
    return Math.sqrt(squares / (windowFrames * 2));
  });
}

function compare(local: number[], remote: number[]) {
  const mean = (a: number[]) =>
    a.reduce((sum, value) => sum + value, 0) / a.length;
  const localMean = mean(local);
  const remoteMean = mean(remote);
  const a = local.map((value) => value - localMean);
  const b = remote.map((value) => value - remoteMean);
  const rms = (values: number[]) =>
    Math.sqrt(mean(values.map((value) => value ** 2)));
  return {
    rmsDb: 20 * Math.log10(rms(remote) / rms(local)),
    correlation: mean(a.map((value, i) => value * b[i])) / (rms(a) * rms(b)),
  };
}

for (const t of [0, 30, 600, 3600]) {
  if (t) await Bun.sleep(32000); // The same key ignores t until its idle broadcast expires.
  try {
    const { mp3, firstMs } = await capture(t);
    const decoded = Bun.spawnSync(
      [
        "ffmpeg",
        "-v",
        "error",
        "-f",
        "mp3",
        "-i",
        "pipe:0",
        "-ar",
        String(SAMPLE_RATE),
        "-ac",
        "2",
        "-f",
        "f32le",
        "pipe:1",
      ],
      { stdin: mp3, stderr: "pipe" },
    );
    if (decoded.exitCode !== 0 || decoded.stderr.length)
      throw new Error(
        decoded.stderr.toString() || "ffmpeg could not decode MP3",
      );
    const remote = new Float32Array(
      decoded.stdout.buffer,
      decoded.stdout.byteOffset,
      decoded.stdout.byteLength / 4,
    );
    if (remote.length < (seconds + 0.05) * SAMPLE_RATE * 2)
      throw new Error("Decoded audio is shorter than the comparison window");
    const pcm = new Float32Array(seconds * SAMPLE_RATE * 2);
    const renderer = await createRenderer(scene, scene.seed, t, false);
    let sample = 0;
    for (let frame = 0; frame < seconds * SAMPLE_RATE; frame += TICK_FRAMES)
      renderer.render(TICK_FRAMES, (left, right) => {
        for (let i = 0; i < left.length; i++) {
          pcm[sample++] = left[i];
          pcm[sample++] = right[i];
        }
      });
    renderer.close();
    const local = envelope(pcm);
    // Allow up to 50 ms for untagged MP3 encoder/decoder delay.
    const best = Array.from({ length: 51 }, (_, delayMs) => ({
      delayMs,
      ...compare(local, envelope(remote, (delayMs * SAMPLE_RATE) / 1000)),
    })).sort((a, b) => b.correlation - a.correlation)[0];
    const pass =
      firstMs <= 2000 && Math.abs(best.rmsDb) <= 1.5 && best.correlation >= 0.8;
    console.log(
      JSON.stringify({ t, firstMs: Math.round(firstMs), ...best, pass }),
    );
    if (!pass) process.exitCode = 1;
  } catch {
    console.error(`Handoff check failed at t=${t}`);
    process.exitCode = 1;
  }
}
