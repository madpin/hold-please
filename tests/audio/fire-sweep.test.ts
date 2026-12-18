// Seeded fire and rain+fire parameter sweep. HP_FIRE_SWEEP_SEC overrides the 180 s CI render.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Engine, Rng } from "../../packages/engine/src/index";
import {
  FIRE_GROUPS,
  FIRE_PARAMS,
  fireDirector,
  fireSlice,
  MIX_PRESETS,
  type Mix,
} from "../../packages/scene/src/index";

const rate = 48000;
const seconds = Number(process.env.HP_FIRE_SWEEP_SEC ?? 180);
if (!Number.isSafeInteger(seconds) || seconds < 1)
  throw new Error("HP_FIRE_SWEEP_SEC must be a positive whole number");

test(
  "[slow] random fire and rain+fire sweeps stay finite and below -1 dBFS",
  () => {
    const rng = new Rng(90210);
    const scene: Mix = structuredClone(MIX_PRESETS["mix/hearth-rain"]);
    const fire = scene.layers.find((layer) => layer.type === "fire");
    const rain = scene.layers.find((layer) => layer.type === "rain");
    if (!fire || !rain) throw new Error("Missing sweep layers");
    const engine = new Engine({ sampleRate: rate, seed: scene.seed });
    const l = new Float32Array(128),
      r = l.slice();
    const KNOWN_F8B = [
      { second: 168, check: "peak", measured: -0.544342, limit: "< -1 dBFS" },
    ];
    const findings: typeof KNOWN_F8B = [];
    let peak = 0;
    Bun.gc(true);
    let before = process.memoryUsage().heapUsed;
    for (let t = 0; t < seconds; t++) {
      if (t === 12) {
        Bun.gc(true);
        before = process.memoryUsage().heapUsed;
      }
      let secondPeak = 0;
      for (const group of FIRE_GROUPS) {
        for (const [key, spec] of Object.entries(FIRE_PARAMS[group])) {
          const value =
            spec.kind === "choice"
              ? spec.values[Math.floor(rng.uniform() * spec.values.length)]
              : spec.min + rng.uniform() * (spec.max - spec.min);
          Object.assign(fire.params[group], { [key]: value });
        }
      }
      const fuel = fire.params.fuel;
      const total = Math.max(1, fuel.coal + fuel.gas + fuel.electric);
      fuel.coal /= total;
      fuel.gas /= total;
      fuel.electric /= total;
      if (t % 5 !== 4) {
        fuel.gas = Number(t % 5 === 1);
        fuel.coal = Number(t % 5 === 2);
        fuel.electric = Number(t % 5 === 3);
      }
      // Exercise both public distance endpoints and the engine's far-distance clamp.
      if (t % 8 < 3) fire.params.fire.distance = [0.3, 30, 60][t % 8];
      scene.layers = t % 2 ? [rain, fire] : [fire];
      rain.params.rain.intensity = rng.uniform();
      engine.setMix(scene, t === 0 ? 0 : rng.uniform() / 4);
      const chunk = fireDirector(fireSlice(scene.seed, fire.params), t, 1);
      chunk.events.push(
        { kind: "poker", t: t + 0.25 },
        { kind: "steam", t: t + 0.5 },
        { kind: "purr", t: t + 0.75, dur: 1 },
      );
      chunk.events.sort((a, b) => a.t - b.t);
      engine.pushFireTimeline(chunk);
      for (let frame = 0; frame < rate; frame += 128) {
        engine.render(l, r, 128);
        for (let i = 0; i < 128; i++) {
          if (!Number.isFinite(l[i]) || !Number.isFinite(r[i]))
            throw new Error(
              `nonfinite sweep sample at frame ${t * rate + frame + i}`,
            );
          secondPeak = Math.max(secondPeak, Math.abs(l[i]), Math.abs(r[i]));
        }
      }
      peak = Math.max(peak, secondPeak);
      if (secondPeak >= 10 ** (-1 / 20))
        findings.push({
          second: t,
          check: "peak",
          measured: 20 * Math.log10(secondPeak),
          limit: "< -1 dBFS",
        });
    }
    Bun.gc(true);
    const heapGrowth = process.memoryUsage().heapUsed - before;
    const dir = process.env.HP_FIRE_GATE_REPORT;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, "sweep.json"),
        JSON.stringify(
          { seconds, peakDb: 20 * Math.log10(peak), heapGrowth, findings },
          null,
          2,
        ),
      );
    }
    if (seconds > 12) expect(heapGrowth).toBeLessThan(8 * 1024 * 1024);
    expect(engine.timeSec).toBe(seconds);
    const expected = KNOWN_F8B.filter((entry) => entry.second < seconds);
    expect(
      findings.map((f) => f.second),
      JSON.stringify(findings),
    ).toEqual(expected.map((f) => f.second));
    for (const [i, f] of findings.entries())
      expect(f.measured).toBeLessThanOrEqual(expected[i].measured + 0.001);
  },
  Math.max(60_000, seconds * 400),
);
