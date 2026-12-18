// Fuel-simplex headroom, determinism and candle envelope measurements.
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { Engine } from "../../packages/engine/src/index";
import { FIRE_PRESETS } from "../../packages/scene/src/index";
import { fuelRender } from "../../tools/fire-fuel-evidence";
import { bandEnergyDb, toMono, welchPsd } from "../../tools/fire-metrics";
import { percentile, shortTermLoudness } from "./loudness";

const rate = 48000;
test("all quarter-step fuel blends preserve stereo samples across host partitions", () => {
  let gridPeak = 0;
  for (const housing of ["hearth", "candle"] as const) {
    for (let gas = 0; gas <= 4; gas++)
      for (let coal = 0; coal <= 4 - gas; coal++)
        for (let electric = 0; electric <= 4 - gas - coal; electric++) {
          const mix = structuredClone(FIRE_PRESETS["fire/wood-hearth"]);
          const p = mix.layers[0].params;
          Object.assign(p.fuel, {
            gas: gas / 4,
            coal: coal / 4,
            electric: electric / 4,
          });
          p.fire.housing = housing;
          function run(block: number, seed: number) {
            mix.seed = seed;
            const engine = new Engine({
              seed,
              sampleRate: rate,
              debugFinite: true,
            });
            engine.setMix(mix, 0);
            const left = new Float32Array(8192),
              right = left.slice();
            for (let at = 0; at < left.length; at += block) {
              const end = Math.min(at + block, left.length);
              engine.render(
                left.subarray(at, end),
                right.subarray(at, end),
                end - at,
              );
            }
            let peak = 0;
            for (let i = 0; i < left.length; i++)
              peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
            gridPeak = Math.max(gridPeak, peak);
            expect(peak).toBeLessThan(10 ** (-1 / 20));
            return createHash("sha256")
              .update(left)
              .update(right)
              .digest("hex");
          }
          const hash = run(128, 101);
          for (const block of [1, 100, 1000, 4096])
            expect(run(block, 101)).toBe(hash);
          expect(run(128, 102)).not.toBe(hash);
        }
  }
  if (process.env.HP_FIRE_MEASURE)
    console.log({ gridPeakDbfs: 20 * Math.log10(gridPeak) });
}, 30000);

test("candle housing suppresses ignition and low combustion energy; wick envelope fluctuates slowly", () => {
  const candle = fuelRender("fire/gas-log", 12, {
      candle: true,
      ignite: true,
      calm: true,
    }),
    gas = fuelRender("fire/gas-log", 12, { ignite: true, calm: true });
  expect(candle.events.some((e) => e.kind === "ignite")).toBe(false);
  const mono = toMono(candle.left, candle.right);
  const low = bandEnergyDb(mono, rate, 0, 150);
  expect(low).toBeLessThan(
    bandEnergyDb(toMono(gas.left, gas.right), rate, 0, 150) - 35,
  );
  expect(low).toBeLessThan(bandEnergyDb(mono, rate, 1500, 4000) - 30);
  const loud = (x: typeof gas) =>
    percentile(shortTermLoudness(x.left, x.right, rate), 0.5);
  expect(loud(candle)).toBeLessThan(loud(gas) - 10);
  const envelope = Float64Array.from(
    { length: Math.floor(mono.length / 480) },
    (_, i) =>
      Math.sqrt(
        mono.subarray(i * 480, (i + 1) * 480).reduce((a, b) => a + b * b, 0) /
          480,
      ),
  );
  const mean = envelope.reduce((a, b) => a + b) / envelope.length;
  const { psd, binHz } = welchPsd(
    envelope.map((v) => v / mean - 1),
    100,
    { segment: 512 },
  );
  const power =
    psd
      .subarray(Math.ceil(0.5 / binHz), Math.floor(6 / binHz) + 1)
      .reduce((a, b) => a + b) * binHz;
  expect(Math.sqrt(power)).toBeGreaterThan(0.075);
});
test("blended fuels reuse render storage", () => {
  const mix = structuredClone(FIRE_PRESETS["fire/wood-hearth"]);
  Object.assign(mix.layers[0].params.fuel, {
    gas: 1 / 3,
    coal: 1 / 3,
    electric: 1 / 3,
  });
  const e = new Engine({ sampleRate: rate, seed: mix.seed });
  e.setMix(mix, 0);
  const l = new Float32Array(128),
    r = l.slice();
  function run() {
    for (let i = 0; i < 4096; i++) e.render(l, r, 128);
    Bun.gc(true);
    return process.memoryUsage();
  }
  for (const housing of ["hearth", "candle"] as const) {
    e.setFireParams({ fire: { housing } }, 0);
    const before = run(),
      after = run();
    if (process.env.HP_FIRE_MEASURE)
      console.log({
        housing,
        heapBytes: after.heapUsed - before.heapUsed,
        arrayBufferBytes: after.arrayBuffers - before.arrayBuffers,
      });
    expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(64 * 1024);
    expect(after.heapUsed - before.heapUsed).toBeLessThan(512 * 1024);
  }
});

test("wood-to-gas ramp keeps adjacent loudness windows within 3 LU", () => {
  const { left, right } = fuelRender("fire/wood-hearth", 12, {
    fuel: [0, 0, 0],
    sweep: true,
  });
  const loudness = shortTermLoudness(left, right, rate);
  let largest = 0;
  for (let i = 1; i < loudness.length; i++)
    largest = Math.max(largest, Math.abs(loudness[i] - loudness[i - 1]));
  expect(largest).toBeLessThan(3);
});

test("candle resonator stays stable at reduced sample rates", () => {
  const mix = FIRE_PRESETS["fire/candle"];
  const engine = new Engine({
    sampleRate: 4000,
    seed: mix.seed,
    debugFinite: true,
  });
  engine.setMix(mix, 0);
  const l = new Float32Array(4000),
    r = l.slice();
  engine.render(l, r, l.length);
  expect(l.every(Number.isFinite)).toBe(true);
});
