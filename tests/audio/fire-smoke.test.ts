// Stereo preset smoke gates. HP_FIRE_SMOKE_SEC=60 selects the manual/nightly render.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { sceneEvents } from "../../apps/server/src/stream/events";
import { Engine } from "../../packages/engine/src/index";
import { listPresets, type Mix } from "../../packages/scene/src/index";
import { percentile, shortTermLoudness, slidingMeans } from "./loudness";

const rate = 48000;
const seconds = Number(process.env.HP_FIRE_SMOKE_SEC ?? 20);
if (![20, 60].includes(seconds))
  throw new Error("HP_FIRE_SMOKE_SEC must be 20 or 60");
type Finding = [id: string, check: string, measured: number, limit: string];
// Durations have distinct medians, including one preset that crosses the limit.
const KNOWN_F8B: [
  id: string,
  check: string,
  ci: number | null,
  nightly: number | null,
  limit: string,
][] = [
  ["fire/wood-hearth", "median", -22.631, -22.809, "-22..-18 LUFS"],
  ["fire/wood-stove", "median", -23.055, -23.515, "-22..-18 LUFS"],
  ["fire/electric-flame", "median", -23.362, -23.397, "-22..-18 LUFS"],
  ["fire/campfire", "median", -24.091, -24.262, "-22..-18 LUFS"],
  ["fire/bonfire", "median", -29.287, -29.006, "-22..-18 LUFS"],
  ["fire/fire-pit", "median", -22.55, -22.901, "-22..-18 LUFS"],
  ["fire/chiminea", "median", -25.31, -24.884, "-22..-18 LUFS"],
  ["fire/candle", "median", -34.089, -34.175, "-22..-18 LUFS"],
  ["fire/torch", "median", -22.085, -22.377, "-22..-18 LUFS"],
  ["fire/sauna-stove", "median", -22.709, null, "-22..-18 LUFS"],
  ["fire/leaf-pile", "median", -26.878, -26.915, "-22..-18 LUFS"],
  ["fire/embers", "median", -27.251, -27.092, "-22..-18 LUFS"],
  ["mix/hearth-rain", "pairedFireMedian", -25.718, -25.319, "-25..-21 LUFS"],
  [
    "mix/campfire-drizzle",
    "pairedFireMedian",
    -26.946,
    -27.167,
    "-25..-21 LUFS",
  ],
];
const rows: {
  id: string;
  rms: number;
  peak: number;
  median: number;
  pairedFireMedian?: number;
  ms: number;
  findings: { check: string; measured: number; limit: string }[];
}[] = [];
afterAll(() => {
  const dir = process.env.HP_FIRE_GATE_REPORT;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "smoke.json"),
    JSON.stringify(
      {
        seconds,
        scenes: rows,
        elapsedMs: rows.reduce((sum, row) => sum + row.ms, 0),
      },
      null,
      2,
    ),
  );
});

function measure(scene: Mix) {
  const engine = new Engine({ sampleRate: rate, seed: scene.seed });
  engine.setMix(scene, 0);
  sceneEvents(scene, 0).feed(0, seconds, engine);
  const frames = seconds * rate;
  const left = new Float32Array(frames),
    right = new Float32Array(frames);
  let squares = 0,
    peak = 0;
  for (let at = 0; at < frames; at += 128) {
    engine.render(
      left.subarray(at, at + 128),
      right.subarray(at, at + 128),
      128,
    );
    for (let i = at; i < at + 128; i++) {
      const l = left[i],
        r = right[i];
      if (!Number.isFinite(l) || !Number.isFinite(r))
        throw new Error(`nonfinite stereo sample at frame ${i}`);
      squares += l * l + r * r;
      peak = Math.max(peak, Math.abs(l), Math.abs(r));
    }
  }
  return {
    rms: 10 * Math.log10(squares / (2 * frames)),
    peak: 20 * Math.log10(peak),
    median: percentile(
      slidingMeans(shortTermLoudness(left, right, rate), 30).subarray(30),
      0.5,
    ),
  };
}
for (const preset of listPresets()) {
  if (preset.kind === "rain") continue;
  test(`${preset.id} stereo smoke`, () => {
    const start = performance.now();
    const m = measure(preset.scene);
    const findings: Finding[] = [];
    let pairedFireMedian: number | undefined;
    function check(name: string, value: number, pass: boolean, limit: string) {
      if (!pass)
        findings.push([preset.id, name, Number(value.toFixed(3)), limit]);
    }
    check("rms", m.rms, m.rms > -60, "> -60 dBFS");
    check("peak", m.peak, m.peak < -1, "< -1 dBFS");
    if (preset.kind === "fire")
      check(
        "median",
        m.median,
        m.median >= -22 && m.median <= -18,
        "-22..-18 LUFS",
      );
    else {
      check("median", m.median, m.median <= -17, "<= -17 LUFS");
      const isolated = structuredClone(preset.scene);
      for (const layer of isolated.layers) layer.mute = layer.type === "rain";
      const fire = measure(isolated);
      pairedFireMedian = fire.median;
      check(
        "pairedFireMedian",
        fire.median,
        fire.median >= -25 && fire.median <= -21,
        "-25..-21 LUFS",
      );
    }
    rows.push({
      id: preset.id,
      ...m,
      pairedFireMedian,
      ms: performance.now() - start,
      findings: findings.map(([, check, measured, limit]) => ({
        check,
        measured,
        limit,
      })),
    });
    const expected = KNOWN_F8B.filter(
      (entry) =>
        entry[0] === preset.id && entry[seconds === 20 ? 2 : 3] !== null,
    );
    expect(
      findings.map(([, name, , limit]) => [name, limit]),
      JSON.stringify(findings),
    ).toEqual(expected.map(([, name, , , limit]) => [name, limit]));
    for (const [, name, measured] of findings) {
      const row = expected.find((entry) => entry[1] === name);
      const baseline = row?.[seconds === 20 ? 2 : 3];
      if (
        typeof baseline === "number" &&
        (name === "median" || name === "pairedFireMedian")
      ) {
        const target =
          name === "pairedFireMedian"
            ? -23
            : preset.kind === "fire"
              ? -20
              : -17;
        expect(Math.sign(measured - target)).toBe(Math.sign(baseline - target));
        // Allow 0.01 LU for cross-platform arithmetic and the rounded baseline.
        expect(Math.abs(measured - target)).toBeLessThanOrEqual(
          Math.abs(baseline - target) + 0.01,
        );
      }
    }
  }, 30_000);
}
