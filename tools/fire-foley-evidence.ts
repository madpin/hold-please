// Isolated Foley WAVs and acoustic measurements through the fire timeline and mixer.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FIRE_COMPONENTS } from "../packages/engine/src/fire/registry";
import { BLOCK } from "../packages/engine/src/fire/trims";
import { FireVoice } from "../packages/engine/src/fire/voice";
import { writeWav } from "../packages/engine/src/wav";
import type { FireDirectorEvent } from "../packages/scene/src/fire/chunk";
import { levels } from "./audio-analysis";
import { bandEnergyDb, welchPsd } from "./fire-metrics";

const rate = 48000;
const seed = 0xf071;
const out = join(process.env.HP_OUT_DIR ?? ".out", "hold-please-audio", "F7");
const onset = 0.25;
const specs = FIRE_COMPONENTS.filter(({ id }) => id === "foley");
const clips = [
  ["kettle", 58, [{ kind: "kettle", t: onset, bout: [12, 30, 8, 6] }]],
  ["clock", 20, []],
  ["purr", 32, [{ kind: "purr", t: onset, dur: 30 }]],
  ["poker", 2, [{ kind: "poker", t: onset }]],
  ["night", 30, []],
  ["steam", 3, [{ kind: "steam", t: onset }]],
] satisfies [string, number, FireDirectorEvent[]][];

function loudness(left: Float32Array, right: Float32Array) {
  let activeEnergy = 0;
  let activeFrames = 0;
  for (let at = 0; at < left.length; at += 480) {
    const end = Math.min(left.length, at + 480);
    let sum = 0;
    for (let i = at; i < end; i++) sum += (left[i] ** 2 + right[i] ** 2) / 2;
    if (sum / (end - at) < 1e-6) continue;
    activeEnergy += sum;
    activeFrames += end - at;
  }
  return {
    ...levels(left, right),
    activeRmsDbfs: 10 * Math.log10(activeEnergy / activeFrames),
    activeSeconds: activeFrames / rate,
  };
}

function clockMetrics(x: Float32Array) {
  const starts: number[] = [];
  const centroids: number[] = [];
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) < 0.00005) continue;
    starts.push(i / rate);
    if (i + 4800 > x.length) break;
    const { frequencies, psd } = welchPsd(x.subarray(i, i + 4800), rate, {
      segment: 512,
    });
    let total = 0;
    let weighted = 0;
    for (let k = 0; k < psd.length; k++) {
      total += psd[k];
      weighted += psd[k] * frequencies[k];
    }
    centroids.push(weighted / total);
    i += rate / 2;
  }
  const intervals = starts.slice(1).map((t, i) => t - starts[i]);
  const average = (parity: number) => {
    const group = centroids.filter((_, i) => i % 2 === parity);
    return group.reduce((a, b) => a + b, 0) / group.length;
  };
  return {
    ticks: starts.length,
    intervalSec: [Math.min(...intervals), Math.max(...intervals)],
    tickTockCentroidsHz: [average(0), average(1)],
  };
}

function purrMetrics(x: Float32Array, sec: number) {
  const start = Math.round((onset + sec) * rate);
  const { psd, binHz } = welchPsd(x.subarray(start, start + rate), rate, {
    segment: rate,
  });
  const peak = (lo: number, hi: number) => {
    let best = Math.ceil(lo / binHz);
    for (let k = best + 1; k <= Math.floor(hi / binHz); k++)
      if (psd[k] > psd[best]) best = k;
    return best;
  };
  const hz = peak(15, 35) * binHz;
  const harmonicDbAboveFloor = [2, 3].map((multiple) => {
    const center = hz * multiple;
    const floor = psd
      .slice(Math.ceil((center + 6) / binHz), Math.ceil((center + 14) / binHz))
      .sort();
    return (
      10 *
      Math.log10(
        psd[peak(center - 3, center + 3)] / floor[Math.floor(floor.length / 2)],
      )
    );
  });
  return { secSinceOnset: sec, fundamentalHz: hz, harmonicDbAboveFloor };
}

function kettleMetrics(x: Float32Array) {
  const slice = (a: number, b: number) =>
    x.subarray((onset + a) * rate, (onset + b) * rate);
  const bubbles = (a: number, b: number) => {
    let last = -Infinity;
    let count = 0;
    const samples = slice(a, b);
    for (let i = 0; i < samples.length; i++) {
      if (Math.abs(samples[i]) < 0.0005) continue;
      if (i - last > 0.012 * rate) count++;
      last = i;
    }
    return count / (b - a);
  };
  const whistle = welchPsd(slice(48, 50), rate);
  let peakBin = 0;
  for (let k = 1; k < whistle.psd.length; k++)
    if (whistle.psd[k] > whistle.psd[peakBin]) peakBin = k;
  const halfPower = whistle.psd[peakBin] / 2;
  let lower = peakBin,
    upper = peakBin;
  while (lower > 0 && whistle.psd[lower - 1] > halfPower) lower--;
  while (upper + 1 < whistle.psd.length && whistle.psd[upper + 1] > halfPower)
    upper++;
  return {
    whistlePeakHz: whistle.frequencies[peakBin],
    whistlePeakHalfPowerWidthHz: (upper - lower + 1) * whistle.binHz,
    earlyLateHeatBubblesPerSec: [bubbles(0, 4), bubbles(8, 12)],
    earlyLateBoilBandDb: [
      [12, 16],
      [38, 42],
    ].map(([a, b]) => bandEnergyDb(slice(a, b), rate, 200, 1500)),
    preWhistleAndWhistleBandDb: [
      [38, 42],
      [48, 50],
    ].map(([a, b]) => bandEnergyDb(slice(a, b), rate, 2500, 3500)),
    postCoolPeak: slice(56.1, 57).reduce(
      (max, v) => Math.max(max, Math.abs(v)),
      0,
    ),
  };
}

mkdirSync(out, { recursive: true });
const measurements: Record<string, unknown> = {};
for (const [name, seconds, events] of clips) {
  const voice = new FireVoice(
    { rate, seed, quality: 2, debugFinite: true },
    specs,
  );
  if (name !== "steam") voice.setParams({ foley: { [name]: 0.5 } }, 0);
  voice.timeline.push(
    {
      v: 1,
      fv: 1,
      kind: "fire",
      seed,
      sliceHash: "evidence",
      t0: 0,
      t1: seconds,
      curves: {},
      events,
    },
    0,
  );
  const left = new Float32Array(seconds * rate);
  const right = new Float32Array(left.length);
  const mid = new Float32Array(left.length);
  for (let frame = 0; frame < left.length; frame += BLOCK) {
    voice.block({
      frame,
      timeSec: frame / rate,
      windGust: 0,
      rainPresent: false,
      rainLevel: 0,
      layerGain: 1,
      quality: 2,
    });
    for (let i = 0; i < Math.min(BLOCK, left.length - frame); i++) {
      mid[frame + i] = voice.fireMid[i];
      left[frame + i] = voice.fireMid[i] + voice.fireSide[i];
      right[frame + i] = voice.fireMid[i] - voice.fireSide[i];
    }
  }
  const measured = loudness(left, right);
  if (
    !Number.isFinite(measured.rms) ||
    !Number.isFinite(measured.peak) ||
    !Number.isFinite(measured.activeRmsDbfs)
  )
    throw new Error(`Invalid or silent ${name} render`);
  measurements[name] = {
    seconds,
    finite: true,
    ...measured,
    ...(name === "clock" && clockMetrics(mid)),
    ...(name === "poker" && {
      thump60to120HzDb: bandEnergyDb(mid, rate, 60, 120),
      clink1to4kHzDb: bandEnergyDb(mid, rate, 1000, 4000),
    }),
    ...(name === "steam" && {
      hiss3to9kHzDb: bandEnergyDb(mid, rate, 3000, 9000),
    }),
    ...(name === "night" && {
      owl300to450HzDb: bandEnergyDb(mid, rate, 300, 450),
      cricket3to5kHzDb: bandEnergyDb(mid, rate, 3000, 5000),
    }),
    ...(name === "purr" && {
      phases: [1, 3].map((s) => purrMetrics(mid, s)),
      preEventPeak: mid
        .subarray(0, onset * rate)
        .reduce((max, v) => Math.max(max, Math.abs(v)), 0),
      postEventPeakAfter10ms: mid
        .subarray((onset + 30.01) * rate)
        .reduce((max, v) => Math.max(max, Math.abs(v)), 0),
    }),
    ...(name === "kettle" && kettleMetrics(mid)),
  };
  writeFileSync(join(out, `${name}.wav`), writeWav(left, right, rate));
}
writeFileSync(
  join(out, "metrics.json"),
  `${JSON.stringify({ status: "built and tested, unheard", rate, seed, distanceMetres: 2.5, activeRmsWindow: "10 ms stereo windows above -60 dBFS RMS", measurements }, null, 2)}\n`,
);
console.log(out);
