// Through-engine fuel renders, stereo loudness and normalized spectral comparisons.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FireEngineEvent } from "../packages/engine/src/fire/events";
import { Engine, writeWav } from "../packages/engine/src/index";
import { FIRE_PRESETS, type FirePresetId } from "../packages/scene/src/index";
import { percentile, shortTermLoudness } from "../tests/audio/loudness";
import { toMono, welchPsd } from "./fire-metrics";

const rate = 48000;
type Options = {
  fuel?: [number, number, number];
  distance?: number;
  candle?: boolean;
  calm?: boolean;
  ignite?: boolean;
  sweep?: boolean;
};
export function fuelRender(
  id: FirePresetId,
  seconds: number,
  opts: Options = {},
) {
  const mix = structuredClone(FIRE_PRESETS[id]),
    params = mix.layers[0].params;
  if (opts.calm) mix.shared.wind.speed = 0;
  if (opts.fuel)
    [params.fuel.gas, params.fuel.coal, params.fuel.electric] = opts.fuel;
  if (opts.distance !== undefined) params.fire.distance = opts.distance;
  if (opts.candle) params.fire.housing = "candle";
  const engine = new Engine({ sampleRate: rate, seed: mix.seed });
  engine.setMix(mix, 0);
  if (opts.ignite)
    engine.pushFireTimeline({
      v: 1,
      fv: 1,
      kind: "fire",
      seed: mix.seed,
      sliceHash: "fuel",
      t0: 0,
      t1: seconds,
      curves: {},
      events: [{ kind: "ignite", t: 5 }],
    });
  const left = new Float32Array(seconds * rate),
    right = new Float32Array(left.length);
  const events: FireEngineEvent[] = [];
  for (let at = 0; at < left.length; at += rate / 2) {
    if (at === rate / 2 && (opts.ignite || opts.sweep))
      engine.setFireParams(
        { fuel: { gas: 1 } },
        opts.sweep ? seconds - 1 : 0.25,
      );
    const end = Math.min(at + rate / 2, left.length);
    engine.render(left.subarray(at, end), right.subarray(at, end), end - at);
    engine.drainFireEvents(events);
  }
  return { left, right, events };
}

export function spectrum(mid: Float64Array) {
  const { psd, binHz } = welchPsd(mid, rate, { segment: 32768 });
  const db = (x: number) => 10 * Math.log10(x);
  const total = psd.reduce((a, b) => a + b, 0);
  const bands = [0, 150, 1000, 3000, 9000].slice(0, 4).map((lo, i) => {
    const hi = [150, 1000, 3000, 9000][i];
    return db(
      psd
        .subarray(Math.ceil(lo / binHz), Math.ceil(hi / binHz))
        .reduce((a, b) => a + b, 0) / total,
    );
  });
  const lines = [100, 200, 300].map((hz) => {
    const k = Math.round(hz / binHz);
    const floor = [...psd.slice(k - 8, k - 3), ...psd.slice(k + 4, k + 9)];
    return {
      level: db(psd[k] / psd[Math.round(100 / binHz)]),
      prominence: db(psd[k] / percentile(floor, 0.5)),
    };
  });
  return { bands, lines, totalPowerDb: db(total * binHz) };
}
function levels(render: ReturnType<typeof fuelRender>) {
  const { left, right } = render;
  const skip = Math.min(rate * 3, Math.floor(left.length / 4));
  let peak = 0;
  for (let i = 0; i < left.length; i++)
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  return {
    peakDbfs: 20 * Math.log10(peak),
    lufs: percentile(
      shortTermLoudness(left.subarray(skip), right.subarray(skip), rate, 3),
      0.5,
    ),
  };
}
if (import.meta.main) {
  const out = join(process.env.HP_OUT_DIR ?? ".out", "hold-please-audio", "F5");
  mkdirSync(join(out, "blends"), { recursive: true });
  const clips: [string, FirePresetId, number, Options][] = [
    ["gas", "fire/gas-log", 60, {}],
    ["electric", "fire/electric-flame", 120, {}],
    ["coal", "fire/coal-grate", 120, {}],
    ["coal-pure", "fire/coal-grate", 60, { fuel: [0, 1, 0] }],
    ["candle", "fire/candle", 120, {}],
    ["wood", "fire/wood-hearth", 60, {}],
    ["candle-calm", "fire/candle", 30, { calm: true }],
    ["ignition", "fire/gas-log", 6, { fuel: [0.45, 0, 0], ignite: true }],
    ["blends/gas-wood", "fire/wood-hearth", 12, { fuel: [0.5, 0, 0] }],
    ["blends/coal-wood", "fire/wood-hearth", 12, { fuel: [0, 0.5, 0] }],
    ["blends/electric-gas", "fire/gas-log", 12, { fuel: [0.5, 0, 0.5] }],
    ["blends/thirds", "fire/wood-hearth", 12, { fuel: [1 / 3, 1 / 3, 1 / 3] }],
    [
      "blends/wood-to-gas",
      "fire/wood-hearth",
      12,
      { fuel: [0, 0, 0], sweep: true },
    ],
  ];
  const measurements: Record<string, unknown> = {};
  for (const [name, id, seconds, opts] of clips) {
    const render = fuelRender(id, seconds, opts);
    const level = levels(render);
    const spectral = spectrum(toMono(render.left, render.right));
    measurements[name] = {
      ...level,
      ...spectral,
      bandDbAtMinus20Lufs: spectral.bands.map(
        (db) => db + spectral.totalPowerDb - 20 - level.lufs,
      ),
      events: render.events.reduce<Record<string, number>>((c, e) => {
        c[e.kind] = (c[e.kind] ?? 0) + 1;
        return c;
      }, {}),
      ...(name === "ignition" && {
        ignitionFrames: render.events
          .filter((e) => e.kind === "ignite")
          .map((e) => e.frame),
      }),
    };
    const wav = join(out, `${name}.wav`);
    writeFileSync(wav, writeWav(render.left, render.right, rate));
    const result = Bun.spawnSync([
      process.execPath,
      "tools/fire-metrics.ts",
      wav,
      "--json",
      ...(["gas", "electric"].includes(name) ? ["--archetype", name] : []),
    ]);
    if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    writeFileSync(join(out, `${name}.json`), result.stdout);
    if (["gas", "electric", "coal", "candle"].includes(name)) {
      for (const distance of [0.3, 30])
        measurements[`${name}-${distance}m`] = levels(
          fuelRender(id, 60, { distance }),
        );
    }
  }
  writeFileSync(
    join(out, "measurements.json"),
    JSON.stringify(measurements, null, 2),
  );
}
