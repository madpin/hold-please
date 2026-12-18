// Thunder distance evidence: renders a directed storm, writes WAV, per-strike CSV and a spectrogram.
// Usage: bun tools/thunder-distance-report.ts <outDir> <name> [--spread 1.6] [--sec 180] [--rate 6]
//   [--distance 3] [--evolution random|passing|static|building] [--rain 0.25] [--arc 5] [--seed 7]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Engine,
  type EngineEvent,
  writeWav,
} from "../packages/engine/src/index";
import {
  clampScene,
  createDefaultScene,
  director,
  directorSlice,
} from "../packages/scene/src/index";
import { Bitmap, viridis } from "./png";

const RATE = 48000;

const twiddles = new Map<number, Float64Array>();
function fft(real: Float64Array, imag: Float64Array): void {
  const size = real.length;
  let table = twiddles.get(size);
  if (!table) {
    table = new Float64Array(size);
    for (let k = 0; k < size / 2; k++) {
      table[2 * k] = Math.cos((-2 * Math.PI * k) / size);
      table[2 * k + 1] = Math.sin((-2 * Math.PI * k) / size);
    }
    twiddles.set(size, table);
  }
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const r = real[i];
      real[i] = real[j];
      real[j] = r;
      const q = imag[i];
      imag[i] = imag[j];
      imag[j] = q;
    }
  }
  for (let span = 2; span <= size; span *= 2) {
    const half = span / 2,
      stride = size / span;
    for (let start = 0; start < size; start += span) {
      for (let k = 0; k < half; k++) {
        const c = table[2 * k * stride],
          s = table[2 * k * stride + 1];
        const i = start + k,
          j = i + half;
        const r = real[j] * c - imag[j] * s;
        const q = real[j] * s + imag[j] * c;
        real[j] = real[i] - r;
        imag[j] = imag[i] - q;
        real[i] += r;
        imag[i] += q;
      }
    }
  }
}

const [outDir, name, ...rest] = Bun.argv.slice(2);
const opt: Record<string, string> = {
  spread: "1.6",
  sec: "180",
  rate: "6",
  distance: "3",
  evolution: "random",
  rain: "0.25",
  arc: "5",
  seed: "7",
};
for (let i = 0; i < rest.length; i += 2) opt[rest[i].slice(2)] = rest[i + 1];
if (!outDir || !name) throw new Error("Usage: <outDir> <name> [--flag value]");
mkdirSync(outDir, { recursive: true });

const scene = createDefaultScene(Number(opt.seed));
scene.rain.intensity = Number(opt.rain);
scene.thunder.rate = Number(opt.rate);
scene.thunder.distance = Number(opt.distance);
scene.thunder.spread = Number(opt.spread);
(scene.director as { evolution: string }).evolution = opt.evolution;
scene.director.arcMin = Number(opt.arc);
const seconds = Number(opt.sec);
const frames = Math.round(seconds * RATE);
const strikes: {
  flash: number;
  distM: number;
  delay: number;
  energy: number;
}[] = [];
const started = performance.now();

function renderScene(rate: number, collect: boolean) {
  const normalized = clampScene({
    ...scene,
    thunder: { ...scene.thunder, rate },
  });
  const engine = new Engine({ sampleRate: RATE, seed: normalized.seed });
  engine.setScene(normalized, 0);
  engine.pushTimeline(director(directorSlice(normalized), 0, seconds + 60));
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  const events: EngineEvent[] = [];
  for (let f = 0; f < frames; f += 4096) {
    const end = Math.min(f + 4096, frames);
    engine.render(l.subarray(f, end), r.subarray(f, end), end - f);
    if (!collect) continue;
    events.length = 0;
    engine.drainEvents(events);
    for (const e of events)
      if (e.type === "lightning")
        strikes.push({
          flash: e.frame / RATE,
          distM: e.distM,
          delay: e.delaySec,
          energy: e.energy,
        });
  }
  return [l, r] as const;
}
const [left, right] = renderScene(Number(opt.rate), true);
// Same scene without thunder: the difference is the thunder alone (rain is independent of it).
const [dryL, dryR] = renderScene(0, false);
const thunderOnly = Float32Array.from(
  left,
  (l, i) => 0.5 * (l - dryL[i] + right[i] - dryR[i]),
);
const mono = Float32Array.from(left, (l, i) => 0.5 * (l + right[i]));
writeFileSync(join(outDir, `${name}.wav`), writeWav(left, right, RATE));

// Window per strike: from arrival onset to +6 s (or the next arrival).
const WINDOW = 6;
const dB = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));
const sig = thunderOnly;
function windowStats(start: number, len: number) {
  const a = Math.max(0, Math.round(start * RATE));
  const b = Math.min(frames, a + Math.round(len * RATE));
  if (b - a < 4096) return { rms: -120, centroid: 0 };
  let sum = 0;
  for (let i = a; i < b; i++) sum += sig[i] ** 2;
  const size = 8192;
  const power = new Float64Array(size / 2 + 1);
  const re = new Float64Array(size),
    im = new Float64Array(size);
  for (let s = a; s + size <= b; s += size) {
    for (let i = 0; i < size; i++)
      re[i] = sig[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    im.fill(0);
    fft(re, im);
    for (let k = 0; k < power.length; k++) power[k] += re[k] ** 2 + im[k] ** 2;
  }
  let tot = 0,
    wt = 0;
  for (let k = 1; k < power.length; k++) {
    tot += power[k];
    wt += ((k * RATE) / size) * power[k];
  }
  return { rms: dB(Math.sqrt(sum / (b - a))), centroid: tot ? wt / tot : 0 };
}
strikes.sort((x, y) => x.flash + x.delay - (y.flash + y.delay));
const rows = [
  "strike,flash_s,dist_m,delay_s,arrival_s,centroid_hz,rms_dbfs,energy",
];
for (const [i, s] of strikes.entries()) {
  const onset = s.flash + s.delay;
  // Thunder that arrives after the render ends is not in the audio: no row.
  if (onset >= seconds - 1) continue;
  const next = strikes[i + 1]
    ? strikes[i + 1].flash + strikes[i + 1].delay
    : 1e9;
  const w = windowStats(onset, Math.min(WINDOW, next - onset));
  rows.push(
    [
      i + 1,
      s.flash.toFixed(2),
      s.distM.toFixed(0),
      s.delay.toFixed(2),
      onset.toFixed(2),
      w.centroid.toFixed(0),
      w.rms.toFixed(1),
      s.energy.toFixed(2),
    ].join(","),
  );
}
writeFileSync(join(outDir, `${name}.strikes.csv`), `${rows.join("\n")}\n`);

// Spectrogram: log frequency 20 Hz..16 kHz, -110..-30 dB, ticks mark each arrival.
{
  const size = 4096,
    cols = 1200,
    h = 256,
    left0 = 40,
    top = 18;
  const hop = Math.max(1, Math.floor((frames - size) / (cols - 1)));
  const img = new Bitmap(left0 + cols + 10, top + h + 24);
  const re = new Float64Array(size),
    im = new Float64Array(size);
  const f0 = 20,
    ratio = 16000 / 20;
  let col = 0;
  for (let s = 0; s + size <= frames && col < cols; s += hop, col++) {
    for (let i = 0; i < size; i++)
      re[i] = mono[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    im.fill(0);
    fft(re, im);
    for (let r = 0; r < h; r++) {
      const lo = f0 * ratio ** (r / h),
        hi = f0 * ratio ** ((r + 1) / h);
      const k0 = Math.floor((lo * size) / RATE),
        k1 = Math.max(k0 + 1, Math.ceil((hi * size) / RATE));
      let m = 0;
      for (let k = k0; k < k1; k++) m = Math.max(m, re[k] ** 2 + im[k] ** 2);
      const db = 10 * Math.log10(m / (size * size) + 1e-14);
      img.pixel(left0 + col, top + h - 1 - r, viridis((db + 110) / 80));
    }
  }
  for (const f of [100, 1000, 10000]) {
    const y =
      top + h - 1 - Math.round((Math.log(f / f0) / Math.log(ratio)) * h);
    img.text(2, y - 2, f >= 1000 ? `${f / 1000}k` : `${f}`, 1);
    img.rect(left0 - 4, y, 4, 1, [220, 220, 220]);
  }
  for (const s of strikes) {
    const x = left0 + Math.round(((s.flash + s.delay) / seconds) * cols);
    img.rect(x, top + h + 2, 1, 6, [255, 255, 255]);
  }
  for (let t = 0; t <= seconds; t += 30)
    img.text(
      left0 + Math.round((t / seconds) * cols) - 4,
      top + h + 12,
      `${t}`,
      1,
    );
  writeFileSync(join(outDir, `${name}.spec.png`), img.png());
}
const d = strikes.map((s) => s.distM).sort((a, b) => a - b);
const q = (p: number) => d[Math.floor(p * (d.length - 1))];
console.log(
  `${name}: ${strikes.length} strikes, dist min ${d[0]?.toFixed(0)} p05 ${q(0.05)?.toFixed(0)} med ${q(0.5)?.toFixed(0)} p95 ${q(0.95)?.toFixed(0)} max ${d.at(-1)?.toFixed(0)} m, at limits(100/40000) ${d.filter((x) => x <= 100.5 || x >= 39999).length}, ${(seconds / ((performance.now() - started) / 1000)).toFixed(1)}x realtime`,
);
