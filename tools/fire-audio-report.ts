// Fireplace audio measurements and listening excerpts for the F8 calibration report.

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sceneEvents } from "../apps/server/src/stream/events";
import { LIMITER_KNEE } from "../packages/engine/src/gain-staging";
import { Engine, writeWav } from "../packages/engine/src/index";
import {
  FIRE_PRESETS,
  MIX_PRESETS,
  type Mix,
} from "../packages/scene/src/index";
import {
  loudnessStats,
  percentile,
  shortTermLoudness,
  slidingMeans,
} from "../tests/audio/loudness";
import { presetCpuBench } from "./fire-bench";

const rate = 48000;
function measure(mix: Mix, seconds: number, wav?: string) {
  const engine = new Engine({ sampleRate: rate, seed: mix.seed, quality: 2 });
  engine.setMix(mix, 0);
  const timeline = sceneEvents(mix, 0);
  const left = new Float32Array(seconds * rate),
    right = new Float32Array(left.length);
  for (let at = 0; at < left.length; at += 128) {
    if (at % rate === 0) timeline.feed(at / rate, at / rate + 1, engine);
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
        if (fire?.type !== "fire") throw new Error(id);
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
const runs = Number(option("--runs", "3"));
if (!Number.isSafeInteger(runs) || runs < 1)
  throw new Error("--runs requires a positive integer");
const out = option("--out", process.env.HP_OUT_DIR ?? ".out");
mkdirSync(join(out, "wavs"), { recursive: true });
function jsonNumber(_: string, value: unknown) {
  return typeof value === "number" && !Number.isFinite(value)
    ? String(value)
    : value;
}
const save = (name: string, data: unknown) =>
  writeFileSync(
    join(out, `${name}.json`),
    `${JSON.stringify(data, jsonNumber, 2)}\n`,
  );
if (!Bun.argv.includes("--reuse-measurements"))
  save("levels", measureLevels(out));
if (Bun.argv.includes("--levels-only")) process.exit(0);

function display(value: unknown): string {
  if (typeof value === "number")
    return value.toLocaleString("en-US", {
      useGrouping: false,
      maximumFractionDigits: 5,
    });
  if (typeof value === "object" && value !== null)
    return JSON.stringify(value, (_, v) =>
      typeof v === "number" ? Number(v.toPrecision(6)) : v,
    );
  return String(value ?? "—");
}
function table(headers: string[], rows: unknown[][]) {
  const cells = (row: unknown[]) =>
    `| ${row.map((x) => display(x).replaceAll("|", "\\|").replaceAll("\n", " ")).join(" | ")} |`;
  return [
    cells(headers),
    cells(headers.map(() => "---")),
    ...rows.map(cells),
  ].join("\n");
}
function section(name: string, body: string) {
  return `## ${name}\n\n${body}\n`;
}
const reuse = Bun.argv.includes("--reuse-measurements");
async function measurements<T>(
  name: string,
  run: () => Promise<T> | T,
): Promise<T> {
  if (reuse) return (await Bun.file(join(out, `${name}.json`)).json()) as T;
  const data = await run();
  save(name, data);
  return data;
}
const cpu = await measurements("cpu", () => presetCpuBench(runs));
if (cpu.runs.length !== runs)
  throw new Error("CPU evidence run count differs from --runs");
const archetypes = await measurements("archetypes", async () =>
  (await import("./fire-metrics")).runFireArchetypeReport(),
);
const levels = (await Bun.file(join(out, "levels.json")).json()) as ReturnType<
  typeof measureLevels
>;
if (!reuse) {
  const tests = ["smoke", "sweep", "pair-trim", "bed"].map(
    (id) => `tests/audio/fire-${id}.test.ts`,
  );
  function runGates(paths: string[], seconds: number, destination: string) {
    const result = Bun.spawnSync([process.execPath, "test", ...paths], {
      cwd: join(import.meta.dir, ".."),
      env: {
        ...process.env,
        HP_FIRE_GATE_REPORT: resolve(destination),
        HP_FIRE_SMOKE_SEC: String(seconds),
        HP_FIRE_SWEEP_SEC: "180",
      },
      stdout: "inherit",
      stderr: "inherit",
    });
    if (result.exitCode !== 0) throw new Error("Audio regression gate failed");
  }
  runGates(tests, 20, out);
  runGates([tests[0]], 60, join(out, "nightly"));
}
const readGate = (name: string) => Bun.file(join(out, `${name}.json`)).json();
const smoke = await readGate("smoke"),
  nightly = await readGate("nightly/smoke"),
  sweep = await readGate("sweep"),
  pair = await readGate("pair");
const nearBedFile = Bun.file(join(out, "near-bed.json"));
const nearBed: Record<string, number> =
  reuse && !(await nearBedFile.exists())
    ? { "fire/bonfire (historical)": -0.54 }
    : await nearBedFile.json();
const priorFindings: Finding[] = [
  {
    id: "F3 default room, 134.8 Hz",
    check: "narrow peak prominence dB",
    value: 6.13,
    limit: "approximately 6",
  },
  {
    id: "F3 room at 10 and 30 m, 38.1 Hz",
    check: "narrow peak prominence dB",
    value: 7.7,
    limit: "approximately 6",
  },
];
const failures: Finding[] = [...levels.failures, ...priorFindings];
for (const [id, value] of Object.entries(nearBed)) {
  if (value >= -1)
    failures.push({
      id,
      check: "0.3 m sample peak dBFS",
      value,
      limit: "< -1",
    });
}
for (const [id, check] of Object.entries(cpu.checks)) {
  if (!check.pass)
    failures.push({
      id,
      check: "CPU budget",
      value: check.actual,
      limit: `${id.startsWith("closed/") ? "<" : "≤"} ${check.limit}`,
    });
}
for (const row of archetypes.results) {
  if (row.pass === false)
    failures.push({
      id: `${row.preset} (${row.domain})`,
      check: row.check,
      value: row.value,
      limit: row.expected ?? "",
    });
}
for (const measurement of [smoke, nightly])
  for (const scene of measurement.scenes)
    for (const entry of scene.findings)
      failures.push({
        id: scene.id,
        check: `${measurement.seconds} s smoke ${entry.check}`,
        value: entry.measured,
        limit: entry.limit,
      });
for (const entry of sweep.findings)
  failures.push({
    id: `sweep at ${entry.second} s`,
    check: entry.check,
    value: entry.measured,
    limit: entry.limit,
  });
const audioSeconds =
  smoke.seconds *
  smoke.scenes.reduce(
    (n: number, s: { pairedFireMedian?: number }) =>
      n + (s.pairedFireMedian === undefined ? 1 : 2),
    0,
  );
const speed = {
  secondsPerPreset: smoke.seconds,
  audioSeconds,
  elapsedSeconds: smoke.elapsedMs / 1000,
  realtimeMultiple: (audioSeconds * 1000) / smoke.elapsedMs,
  estimatedUbuntuSecondsAt3x: (smoke.elapsedMs * 3) / 1000,
};
const method =
  "48 kHz stereo, quality 2, 128 frames, preset seed and director timelines. Level percentiles use the rain fixture convention (3 s sliding means of 400 ms K-weighted LUFS, 100 ms hop, initial 3 s skipped). Peaks include startup. The inter-sample peak is a 4× cubic interpolation estimate. Limiter engagement counts channel samples above the limiter knee. Isolated layers retain their preset gains and paired trim. The fire target is −20 LUFS and the rain reference is the same directed rain scene at unity gain.";
const documents = [
  "# F8a fireplace audio measurements\n",
  method,
  section(
    "Preset summary",
    table(
      [
        "Preset",
        "Median LUFS",
        "Sample peak dBFS",
        ...cpu.runs.map((_, i) => `CPU ${i + 1} (rainUnits)`),
      ],
      Object.entries(cpu.runs[0].rows)
        .filter(([id]) => id !== "component-stress")
        .map(([id]) => [
          id,
          levels.levels[id]?.median,
          levels.levels[id]?.samplePeak,
          ...cpu.runs.map((r) => r.rows[id].total.rainUnits),
        ]),
    ),
  ),
  section(
    "Preset levels",
    table(
      [
        "Preset / variant",
        "Seconds",
        "Median LUFS",
        "p5",
        "p95",
        "Peak dBFS",
        "4× estimate dBFS",
        "Limiter %",
      ],
      Object.entries(levels.levels).map(([id, r]) => [
        id,
        r.seconds,
        r.median,
        r.p5,
        r.p95,
        r.samplePeak,
        r.truePeakEstimate,
        r.limiterPercent,
      ]),
    ),
  ),
  section(
    "Loudness comparisons",
    table(
      ["Scene", "Check", "Measured", "Limit"],
      levels.comparisons.map((r) => [r.id, r.check, r.value, r.limit]),
    ),
  ),
  section(
    "CPU",
    `${cpu.method}\n\n${display(cpu.machine)}\n\nRain reference in ms thread CPU per rendered second: ${cpu.runs.map((r) => display(r.rainUnit)).join(", ")}. Each cell gives ns/sample and rainUnits. Component probes are isolated and totals measure the engine.\n\n${table(
      ["Scene", "Metric", ...cpu.runs.map((_, i) => `Run ${i + 1}`)],
      Object.entries(cpu.runs[0].rows).flatMap(([scene, metrics]) =>
        Object.keys(metrics).map((metric) => [
          scene,
          metric,
          ...cpu.runs.map((run) => {
            const r = run.rows[scene][metric];
            return `${display(r.nsPerSample)} / ${display(r.rainUnits)}`;
          }),
        ]),
      ),
    )}`,
  ),
  section(
    "CPU budget checks",
    table(
      ["Probe", "Median or aggregate", "Cap", "Pass"],
      Object.entries(cpu.checks).map(([id, c]) => [
        id,
        c.actual,
        c.limit,
        c.pass,
      ]),
    ),
  ),
  section(
    "MP3 at 128 kbps",
    `The stream encoder is bundled with the frozen Bun install. The test job and Dockerfile do not provision ffmpeg. The decoder is probed at runtime and its absence skips the codec checks. Codec failures are F10 findings.\n\n${table(
      ["Scene", "Check", "Measured", "Limit", "Pass"],
      archetypes.results
        .filter((r) => r.domain === "codec")
        .map((r) => [r.preset, r.check, r.value, r.expected, r.pass]),
    )}`,
  ),
  section(
    "Section 8 and MP3",
    `${display(archetypes.codec)}\n\n${display(archetypes.mapping)}\n\n${archetypes.limitations.join("\n\n")}\n\n${table(
      ["Scene", "Domain", "Check", "Measured", "Expected", "Pass"],
      archetypes.results.map((r) => [
        r.preset,
        r.domain,
        r.check,
        r.value,
        r.expected,
        r.pass,
      ]),
    )}`,
  ),
  section(
    "CI smoke and sweep",
    `Smoke: ${smoke.seconds} s per scene, ${display(smoke.elapsedMs / 1000)} s elapsed locally for ${audioSeconds} s of audio (${display(speed.realtimeMultiple)}× real time including metering). A 3× slower runner would take ${display(speed.estimatedUbuntuSecondsAt3x)} s against the 90 s file budget. HP_FIRE_SMOKE_SEC=60 measured ${display(nightly.elapsedMs / 1000)} s locally.\n\nSweep: ${display(sweep)}`,
  ),
  section(
    "Pair trim",
    `${table(
      [
        "Layer",
        "Paired dB",
        "Release envelope dB (100 ms windows)",
        "Max envelope error dB",
      ],
      ["rain", "fire"].map((id) => [
        id,
        pair[id].pairedDb,
        pair[id].envelopeDb,
        pair[id].maxErrorDb,
      ]),
    )}\n\nMuting fire: max residual ${display(pair.mute.maxResidual)}, settled rain sample delta ${display(pair.mute.maxDelta)}.`,
  ),
  section(
    "Preset beds at 0.3 m",
    table(
      ["Preset", "2 s sample peak dBFS (crackle off)"],
      Object.entries(nearBed),
    ),
  ),
  section(
    "Prior isolated measurements",
    "The shared room return measured 6.13 dB prominence at 134.8 Hz at default distance and 7.70 dB at 38.1 Hz at 10 and 30 m against a target of approximately 6 dB. These component measurements use different conditions from the preset smoke gate.",
  ),
  section(
    "Calibration findings",
    table(
      ["Scene", "Check", "Measured", "Limit"],
      failures.map((r) => [r.id, r.check, r.value, r.limit]),
    ),
  ),
  "Listening gate (async, does not block merge): compare hearth and campfire attacks, gas hiss and electric repetition, then mute fire in hearth-rain and listen for a rain-level step.\n",
];
save("report", {
  method,
  speed,
  cpu,
  loudness: levels,
  archetypes,
  priorFindings,
  nearBed,
  smoke,
  nightly,
  sweep,
  pair,
  failures,
});
writeFileSync(join(out, "report.md"), documents.join("\n"));
