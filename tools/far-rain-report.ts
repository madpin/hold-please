// Far-rain report: renders presets at several distances and writes WAV, spectrogram,
// modulation spectrum PNGs and a metrics CSV. Usage:
//   bun tools/far-rain-report.ts <outDir> [--sec 30] [--cases a,b] [--distances 25,50] [--sweep-name sweep_before.wav] [--no-sweep]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Engine, writeWav } from "../packages/engine/src/index";
import {
  clampScene,
  createDefaultScene,
  getPreset,
  type Scene,
} from "../packages/scene/src/index";
import {
  bandpass,
  envelope,
  modulationSpectrum,
  mono,
  OCTAVES,
  RATE,
  sliderFor,
  stft,
  summarize,
} from "./far-rain-analysis";
import { Bitmap, viridis } from "./png";

const DISTANCES = [25, 50, 100, 200, 400, 800];
const CASES: Record<string, () => Scene> = {
  "drizzle-leaves": () => getPreset("drizzle-leaves") as Scene,
  default: () => createDefaultScene(1),
  "tent-downpour": () => getPreset("tent-downpour") as Scene,
  "default-i02": () => ({
    ...createDefaultScene(1),
    rain: { ...createDefaultScene(1).rain, intensity: 0.2 },
  }),
  "default-i09": () => ({
    ...createDefaultScene(1),
    rain: { ...createDefaultScene(1).rain, intensity: 0.9 },
  }),
};

function sceneFor(name: string, meters: number): Scene {
  const scene = structuredClone(CASES[name]());
  scene.rain.distance = Math.min(1, sliderFor(meters));
  scene.thunder.rate = 0; // isolate the rain
  return clampScene(scene);
}

function render(scene: Scene, seconds: number) {
  const engine = new Engine({ sampleRate: RATE, seed: scene.seed, quality: 2 });
  engine.setScene(scene, 0);
  const frames = Math.round(seconds * RATE);
  const left = new Float32Array(frames),
    right = new Float32Array(frames);
  engine.render(left, right, frames);
  return { left, right };
}

/** ISO 9613-1 absorption coefficient in dB/m (20 C, 70 % RH, 101.325 kPa). */
export function isoAbsorption(f: number, tempC = 20, rh = 70) {
  const T = tempC + 273.15,
    T0 = 293.15,
    T01 = 273.16;
  const C = -6.8346 * (T01 / T) ** 1.261 + 4.6151;
  const h = rh * 10 ** C; // pressure ratio = 1
  const frO = 24 + (4.04e4 * h * (0.02 + h)) / (0.391 + h);
  const frN =
    (T / T0) ** -0.5 *
    (9 + 280 * h * Math.exp(-4.17 * ((T0 / T) ** (1 / 3) - 1)));
  const a =
    8.686 *
    f *
    f *
    (1.84e-11 * (T / T0) ** 0.5 +
      (T / T0) ** -2.5 *
        ((0.01275 * Math.exp(-2239.1 / T)) / (frO + (f * f) / frO) +
          (0.1068 * Math.exp(-3352 / T)) / (frN + (f * f) / frN)));
  return a;
}

function fmt(n: number) {
  return Number.isFinite(n) ? Number(n.toPrecision(4)) : n;
}

const label = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`);

function spectrogram(x: Float32Array, title: string): Bitmap {
  const size = 4096,
    cols = 1400,
    rows = 384,
    left = 52,
    top = 18;
  const img = new Bitmap(left + cols + 10, top + rows + 22);
  const hop = Math.max(1, Math.floor((x.length - size) / (cols - 1)));
  const binHz = RATE / size;
  const norm = (size / 4) ** 2;
  const ranges = Array.from({ length: rows }, (_, r) => {
    const hi = 20 * 1000 ** ((rows - r) / rows),
      lo = 20 * 1000 ** ((rows - r - 1) / rows);
    const a = Math.floor(Math.min(lo, 20000) / binHz);
    return [
      a,
      Math.max(a + 1, Math.ceil(Math.min(hi, 20000) / binHz)),
    ] as const;
  });
  stft(x, size, hop, (re, im, frame) => {
    if (frame >= cols) return;
    for (let r = 0; r < rows; r++) {
      const [a, b] = ranges[r];
      let p = 0;
      for (let k = a; k < b; k++) p += re[k] ** 2 + im[k] ** 2;
      const db = 10 * Math.log10(p / (b - a) / norm + 1e-20);
      img.pixel(left + frame, top + r, viridis((db + 120) / 90)); // -120..-30 dB
    }
  });
  img.text(left, 4, `${title} spectrogram -120..-30 dB`, 1);
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
    const y = top + Math.round(rows * (1 - Math.log(f / 20) / Math.log(1000)));
    img.rect(left - 4, y, 4, 1, [200, 200, 200]);
    img.text(left - 8 - img.textWidth(label(f), 1), y - 2, label(f), 1);
  }
  const seconds = x.length / RATE;
  for (let s = 0; s <= seconds; s += 5) {
    const px = left + Math.round((s / seconds) * (cols - 1));
    img.rect(px, top + rows, 1, 4, [200, 200, 200]);
    img.text(px - 3, top + rows + 8, `${s}`, 1);
  }
  return img;
}

const MOD_BANDS = [125, ...OCTAVES] as const;

function modulationImage(x: Float32Array, title: string) {
  const fMin = 0.05,
    perOct = 6,
    octs = Math.log2(200 / fMin),
    cols = Math.round(octs * perOct),
    cw = 16,
    rh = 36,
    left = 52,
    top = 18;
  const img = new Bitmap(
    left + cols * cw + 10,
    top + MOD_BANDS.length * rh + 24,
  );
  img.text(left, 4, `${title} modulation depth 0.05-200 Hz, -60..0 dB`, 1);
  MOD_BANDS.forEach((center, row) => {
    const band = bandpass(
      x,
      center / Math.SQRT2,
      Math.min(center * Math.SQRT2, 20000),
    );
    const spec = modulationSpectrum(envelope(band), 16384);
    let total = 0;
    for (let k = 1; k < spec.power.length; k++) total += spec.power[k];
    const sums = new Float64Array(cols);
    for (let k = 1; k < spec.power.length; k++) {
      const hz = k * spec.binHz;
      const c = Math.floor(Math.log2(hz / fMin) * perOct);
      if (c >= 0 && c < cols) sums[c] += spec.power[k];
    }
    for (let c = 0; c < cols; c++) {
      const depth = Math.sqrt((spec.variance * sums[c]) / (total || 1));
      const db = 20 * Math.log10(depth + 1e-9);
      img.rect(
        left + c * cw,
        top + (MOD_BANDS.length - 1 - row) * rh,
        cw,
        rh,
        viridis((db + 60) / 60),
      );
    }
    img.text(
      4,
      top + (MOD_BANDS.length - 1 - row) * rh + rh / 2 - 3,
      `${label(center)}Hz`,
      1,
    );
  });
  for (const f of [0.1, 0.5, 1, 2, 5, 10, 20, 50, 100, 200]) {
    const px = left + Math.round(Math.log2(f / fMin) * perOct * cw);
    img.rect(px, top + MOD_BANDS.length * rh, 1, 4, [200, 200, 200]);
    img.text(px - 4, top + MOD_BANDS.length * rh + 8, `${f}`, 1);
  }
  return img;
}

function parse(argv: string[]) {
  const [outDir, ...rest] = argv;
  if (!outDir || outDir.startsWith("--"))
    throw new Error(
      "Usage: far-rain-report <outDir> [--sec N] [--cases a,b] [--distances m,m] [--no-sweep]",
    );
  const o = {
    outDir,
    sec: 30,
    cases: Object.keys(CASES),
    distances: DISTANCES,
    sweep: true,
    sweepName: "sweep_before.wav",
  };
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (flag === "--no-sweep") o.sweep = false;
    else if (flag === "--sec") o.sec = Number(rest[++i]);
    else if (flag === "--cases") o.cases = rest[++i].split(",");
    else if (flag === "--distances")
      o.distances = rest[++i].split(",").map(Number);
    else if (flag === "--sweep-name") o.sweepName = rest[++i];
    else throw new Error(`Unknown flag ${flag}`);
  }
  return o;
}

function main() {
  const o = parse(process.argv.slice(2));
  if (!(o.sec >= 20))
    throw new Error(
      "--sec must be at least 20 (2 s skipped at each end, 16 s modulation window)",
    );
  mkdirSync(o.outDir, { recursive: true });
  const header = [
    "case",
    "meters",
    "rmsDb",
    "peakDb",
    ...OCTAVES.map((f) => `L${f}`),
    "centroid",
    "slopeDbOct",
    "tiltDb8k_500",
    "isoTiltDb",
    "midSideDb",
    ...["300-1k", "1k-3k", "3k-8k"].flatMap((b) =>
      ["slow", "patter", "rough", "kurt", "onsets"].map((m) => `${m}_${b}`),
    ),
    "driftDb",
    ...OCTAVES.map((f) => `corr${f}`),
    ...OCTAVES.map((f) => `coh${f}`),
    "blockLineDb",
  ];
  const rows: string[] = [header.join(",")];
  for (const name of o.cases) {
    let ref: ReturnType<typeof summarize> | undefined;
    for (const meters of o.distances) {
      const t0 = Date.now();
      const { left, right } = render(sceneFor(name, meters), o.sec);
      const base = join(o.outDir, `${name}_d${meters}m`);
      writeFileSync(`${base}.wav`, writeWav(left, right, RATE));
      const m = mono(left, right);
      const body = m.subarray(2 * RATE);
      writeFileSync(
        `${base}.spec.png`,
        spectrogram(m, `${name} ${meters}m`).png(),
      );
      writeFileSync(
        `${base}.mod.png`,
        modulationImage(body, `${name} ${meters}m`).png(),
      );
      const s = summarize(left, right);
      ref ??= s;
      // mid/side energy
      let mid = 0,
        side = 0;
      for (let i = 2 * RATE; i < left.length; i++) {
        mid += (left[i] + right[i]) ** 2 / 4;
        side += (left[i] - right[i]) ** 2 / 4;
      }
      // spectral slope: least squares of octave dB over log2 f, 250..8000
      const xs = OCTAVES.slice(0, 6).map((f) => Math.log2(f));
      const ys = s.octaveDb.slice(0, 6);
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length,
        my = ys.reduce((a, b) => a + b, 0) / ys.length;
      const slope =
        xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) /
        xs.reduce((a, x) => a + (x - mx) ** 2, 0);
      const tilt =
        s.octaveDb[5] - s.octaveDb[1] - (ref.octaveDb[5] - ref.octaveDb[1]);
      const refM = o.distances[0];
      const iso = -(
        (isoAbsorption(8000) - isoAbsorption(500)) *
        (meters - refM)
      );
      rows.push(
        [
          name,
          meters,
          fmt(s.rmsDb),
          fmt(s.peakDb),
          ...s.octaveDb.map(fmt),
          fmt(s.octaveCentroid),
          fmt(slope),
          fmt(tilt),
          fmt(iso),
          fmt(10 * Math.log10(side / mid + 1e-20)),
          ...s.bands.flatMap((b) =>
            [b.slow, b.patter, b.rough, b.kurtosis, b.onsets].map(fmt),
          ),
          fmt(s.drift),
          ...s.stereo.map((b) => fmt(b.correlation)),
          ...s.stereo.map((b) => fmt(b.coherence)),
          fmt(s.blockLine),
        ].join(","),
      );
      console.error(
        `${name} ${meters} m done in ${((Date.now() - t0) / 1000).toFixed(1)} s`,
      );
    }
  }
  const csv = rows.join("\n");
  writeFileSync(join(o.outDir, "metrics.csv"), `${csv}\n`);
  console.log(csv);
  if (o.sweep) sweep(o.outDir, o.sweepName);
}

/** 60 s default scene, distance moving 2 m -> 800 m (slider 0 -> 1) via setParams automation. */
function sweep(outDir: string, fileName: string) {
  const seconds = 60,
    step = 0.25;
  const scene = createDefaultScene(1);
  scene.rain.distance = 0;
  scene.thunder.rate = 0;
  const engine = new Engine({ sampleRate: RATE, seed: scene.seed, quality: 2 });
  engine.setScene(clampScene(scene), 0);
  const frames = seconds * RATE,
    chunk = Math.round(step * RATE);
  const left = new Float32Array(frames),
    right = new Float32Array(frames);
  for (let at = 0; at < frames; at += chunk) {
    engine.setParams(
      { rain: { distance: Math.min(1, (at + chunk) / frames) } },
      step,
    );
    engine.render(
      left.subarray(at, at + chunk),
      right.subarray(at, at + chunk),
      chunk,
    );
  }
  writeFileSync(join(outDir, fileName), writeWav(left, right, RATE));
}

if (import.meta.main) main();
