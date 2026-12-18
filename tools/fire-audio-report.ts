// Fireplace audio measurements and listening excerpts for the F8 calibration report.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LIMITER_KNEE } from "../packages/engine/src/gain-staging";
import { Engine, writeWav } from "../packages/engine/src/index";
import {
  director,
  directorSlice,
  FIRE_PRESETS,
  fireDirector,
  fireSlice,
  MIX_PRESETS,
  type Mix,
  splitMix,
} from "../packages/scene/src/index";
import {
  loudnessStats,
  percentile,
  shortTermLoudness,
  slidingMeans,
} from "../tests/audio/loudness";

const rate = 48000;
function measure(mix: Mix, seconds: number, wav?: string) {
  const engine = new Engine({ sampleRate: rate, seed: mix.seed, quality: 2 });
  engine.setMix(mix, 0);
  const scene = splitMix(mix);
  if (scene.layers.rain)
    engine.pushTimeline(director(directorSlice(scene.base), 0, 300));
  if (scene.layers.fire)
    engine.pushFireTimeline(
      fireDirector(fireSlice(mix.seed, scene.layers.fire.params), 0, 300),
    );
  const left = new Float32Array(seconds * rate),
    right = new Float32Array(left.length);
  for (let at = 0; at < left.length; at += 128) {
    const n = Math.min(128, left.length - at);
    engine.render(left.subarray(at, at + n), right.subarray(at, at + n), n);
  }
  if (wav)
    writeFileSync(
      wav,
      writeWav(left.subarray(0, 30 * rate), right.subarray(0, 30 * rate), rate),
    );
  let samplePeak = 0,
    interpolatedPeak = 0,
    limited = 0;
  for (const channel of [left, right]) {
    for (let i = 0; i < channel.length; i++) {
      const b = channel[i],
        mag = Math.abs(b);
      samplePeak = Math.max(samplePeak, mag);
      if (mag > LIMITER_KNEE) limited++;
      if (i < 1 || i + 2 >= channel.length) continue;
      const a = channel[i - 1],
        c = channel[i + 1],
        d = channel[i + 2];
      // Cubic interpolation evaluated at the three inter-sample quarter points.
      const k1 = (c - a) / 2,
        k2 = a - 2.5 * b + 2 * c - d / 2,
        k3 = (d - a) / 2 + 1.5 * (b - c);
      for (const t of quarterPoints)
        interpolatedPeak = Math.max(
          interpolatedPeak,
          Math.abs(b + t * (k1 + t * (k2 + t * k3))),
        );
    }
  }
  const windows = shortTermLoudness(left, right, rate).subarray(30);
  const means = slidingMeans(windows, 30);
  return {
    seconds,
    median: percentile(means, 0.5),
    p5: percentile(means, 0.05),
    p95: percentile(means, 0.95),
    samplePeak: 20 * Math.log10(samplePeak),
    truePeakEstimate: 20 * Math.log10(Math.max(samplePeak, interpolatedPeak)),
    limiterPercent: (100 * limited) / (2 * left.length),
    ...loudnessStats(windows),
  };
}
const quarterPoints = [0.25, 0.5, 0.75];
type Finding = { id: string; check: string; value: unknown; limit: string };
function measureLevels(out: string) {
  const levels: Record<string, ReturnType<typeof measure>> = {};
  const failures: Finding[] = [];
  const comparisons: Finding[] = [];
  function check(
    id: string,
    check: string,
    value: number,
    limit: string,
    pass: boolean,
  ) {
    const row = { id, check, value, limit };
    comparisons.push(row);
    if (!pass) failures.push(row);
  }
  for (const [id, preset] of Object.entries({
    ...FIRE_PRESETS,
    ...MIX_PRESETS,
  })) {
    const isMix = preset.layers.length === 2;
    const run = (variant: string, mix: Mix, seconds = 120) => {
      const key = variant ? `${id} ${variant}` : id;
      const row = measure(
        mix,
        seconds,
        variant ? undefined : join(out, "wavs", `${id.replace("/", "-")}.wav`),
      );
      levels[key] = row;
      check(
        key,
        "sample peak dBFS",
        row.samplePeak,
        "< -1",
        row.samplePeak < -1,
      );
      return row;
    };
    const row = run("", preset);
    check(
      id,
      "median LUFS",
      row.median,
      isMix ? "≤ -17" : "-22 to -18",
      isMix ? row.median <= -17 : row.median >= -22 && row.median <= -18,
    );
    if (isMix) {
      check(
        id,
        "limiter engaged (%)",
        row.limiterPercent,
        "< 5",
        row.limiterPercent < 5,
      );
      const unity = structuredClone(preset);
      for (const layer of unity.layers) layer.gain = 0;
      const single = {
        ...unity,
        layers: unity.layers.filter((l) => l.type === "rain"),
      };
      const reference = run("rain reference (0 dB)", single).median;
      const rise = run("both at 0 dB", unity).median - reference;
      check(id, "interaction rise LU", rise, "≤ 3", rise <= 3);
      for (const type of ["fire", "rain"] as const) {
        const solo = structuredClone(preset);
        for (const layer of solo.layers) layer.mute = layer.type !== type;
        const gain = solo.layers.find((l) => l.type === type)?.gain ?? 0;
        const target = (type === "fire" ? -20 : reference) + gain - 3;
        const median = run(`${type} in pair`, solo).median;
        check(
          id,
          `${type} in pair LUFS`,
          median,
          `${target - 2} to ${target + 2}`,
          Math.abs(median - target) <= 2,
        );
      }
    } else {
      for (const mode of ["steady", "tended"] as const) {
        const copy = structuredClone(preset);
        const fire = copy.layers.find((l) => l.type === "fire");
        if (!fire) throw new Error(id);
        const reuse = mode === "steady" && fire.params.life.mode === mode;
        fire.params.life.mode = mode;
        const stats = reuse
          ? row
          : run(mode, copy, mode === "steady" ? 120 : 300);
        const key = `${id} ${mode}`;
        const limit = mode === "steady" ? 2 : 3;
        check(
          key,
          "400 ms p95-p5 LU",
          stats.range,
          `≤ ${limit}`,
          stats.range <= limit,
        );
        if (mode === "tended") {
          check(
            key,
            "3 s spread LU",
            stats.meanSpread,
            "≤ 3",
            stats.meanSpread <= 3,
          );
          check(
            key,
            "10 s change LU",
            stats.change10s,
            "≤ 1.5",
            stats.change10s <= 1.5,
          );
          check(
            key,
            "300 s peak dBFS",
            stats.samplePeak,
            "≤ -3",
            stats.samplePeak <= -3,
          );
        }
      }
    }
    console.log("Measured", id);
  }
  return { levels, comparisons, failures };
}
function option(name: string, fallback: string) {
  const i = Bun.argv.indexOf(name);
  if (i < 0) return fallback;
  if (!Bun.argv[i + 1] || Bun.argv[i + 1].startsWith("--"))
    throw new Error(`${name} requires a value`);
  return Bun.argv[i + 1];
}
const out = option("--out", process.env.HP_OUT_DIR ?? ".out");
mkdirSync(join(out, "wavs"), { recursive: true });
const save = (name: string, data: unknown) =>
  writeFileSync(
    join(out, `${name}.json`),
    `${JSON.stringify(data, null, 2)}\n`,
  );
if (!Bun.argv.includes("--reuse-levels")) save("levels", measureLevels(out));
