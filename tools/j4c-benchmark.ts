// Full-scene throughput and thread CPU time at native block size.

import { surfaces } from "../packages/engine/src/drops/physics";
import { Biquad } from "../packages/engine/src/dsp/biquad";
import { EnvironmentChannel } from "../packages/engine/src/environment";
import { EventRing } from "../packages/engine/src/events";
import { limit } from "../packages/engine/src/gain-staging";
import { Engine } from "../packages/engine/src/index";
import { Reverb } from "../packages/engine/src/reverb";
import { WindBus } from "../packages/engine/src/wind";
import { createDefaultScene } from "../packages/scene/src/index";

export function benchmarkFullScene(stress = false) {
  const rate = 48000,
    frames = 128,
    blocks = 15000;
  const scene = createDefaultScene(1);
  scene.env.listener = "indoors";
  scene.env.reverb = 1;
  Object.assign(scene.wind, { speed: 1, gustiness: 1, howl: 1, rustle: 1 });
  if (stress)
    Object.assign(scene.rain, { intensity: 1, distance: 0, closeness: 1 });
  scene.master.tone = 0.25;
  Object.assign(scene.thunder, { distance: 0.5, spread: 0, roll: 1, power: 1 });
  for (const surface of surfaces) scene.surfaces[surface] = 1;
  const engine = new Engine({ sampleRate: rate, seed: 1 });
  engine.setScene(scene, 0);
  const left = new Float32Array(frames),
    right = left.slice();
  const strike = { u: 0, z: 0, beta: 1, bearing: 0.25, strokes: 1, seed: 1 };
  // Six flashes/minute in the full scene; the stress run overlaps three rolls.
  const strikeInterval = stress ? 750 : 3750;
  const schedule = (i: number) => {
    if (i % strikeInterval === 0) engine.triggerStrike(strike);
  };
  for (let i = 0; i < 4096; i++) {
    schedule(i);
    engine.render(left, right, frames);
  }
  const start = performance.now();
  const cpuStart = process.threadCpuUsage();
  for (let i = 0; i < blocks; i++) {
    schedule(i);
    engine.render(left, right, frames);
  }
  const budget = (1000 * frames) / rate;
  const speed = (budget * blocks) / (performance.now() - start);
  const cpu = process.threadCpuUsage(cpuStart);
  const cpuSpeed = (budget * blocks * 1000) / (cpu.user + cpu.system);
  let total = 0,
    worst = 0;
  for (let i = 0; i < blocks; i++) {
    schedule(i);
    const start = process.threadCpuUsage();
    engine.render(left, right, frames);
    const { user, system } = process.threadCpuUsage(start);
    const ms = (user + system) / 1000;
    total += ms;
    worst = Math.max(worst, ms);
  }
  const mean = total / blocks;
  return {
    speed,
    mean,
    worst,
    cpuSpeed,
    report: `${stress ? "Maximum rain" : "Default rain"} | full scene 48 kHz, tier 2, 128 frames | ${speed.toFixed(1)}x wall time | ${cpuSpeed.toFixed(1)}x thread CPU | mean ${mean.toFixed(4)} ms (${((100 * mean) / budget).toFixed(2)}%) | worst ${worst.toFixed(4)} ms (${((100 * worst) / budget).toFixed(2)}%)`,
  };
}
export function componentTimings() {
  const rate = 48000;
  const wind = new WindBus(rate, 1, new EventRing());
  wind.configure({ wind: { speed: 1, howl: 1, rustle: 1, gustiness: 1 } });
  const reverb = new Reverb(rate);
  reverb.setSpace("room");
  const env = [new EnvironmentChannel(rate), new EnvironmentChannel(rate)];
  const low = [new Biquad(), new Biquad()],
    high = [new Biquad(), new Biquad()];
  for (let i = 0; i < 2; i++) {
    low[i].configure("lowshelf", rate, 150, undefined, -1);
    high[i].configure("highshelf", rate, 6000, undefined, 1.25);
  }
  const input = Float64Array.from(
    { length: 128 },
    (_, i) => 0.12 * Math.sin(i),
  );
  const output = new Float64Array(128);
  function time(label: string, render: (frame: number) => void) {
    for (let i = 0; i < 2048; i++) render(i * 128);
    const start = process.threadCpuUsage();
    const blocks = 32000;
    for (let i = 0; i < blocks; i++) render((i + 2048) * 128);
    const cpu = process.threadCpuUsage(start);
    if (!Number.isFinite(output[127]))
      throw new Error("Nonfinite benchmark output");
    const mean = (cpu.user + cpu.system) / (blocks * 1000);
    return `${label}: ${mean.toFixed(5)} ms/block (${((100 * mean) / (128 / 48)).toFixed(3)}%)`;
  }
  return [
    time("Wind (design 55 ops/sample)", (frame) => {
      wind.block(frame, 1, 1);
      for (let i = 0; i < 128; i++) output[i] = wind.next();
    }),
    time("Eight-line FDN (design 80 ops/sample)", () => {
      reverb.block();
      for (let i = 0; i < 128; i++) {
        reverb.next(input[i]);
        output[i] = reverb.mid + reverb.side;
      }
    }),
    time("Indoor filters and stereo master (design 55 ops/sample)", () => {
      for (let i = 0; i < 2; i++) {
        env[i].update("indoors", 1, 1);
        for (let n = 0; n < 128; n++) {
          const mix = env[i].rain(input[n]) + env[i].thunder(input[127 - n]);
          output[n] = limit(high[i].next(low[i].next(mix)));
        }
      }
    }),
  ];
}

if (import.meta.main) {
  console.log(benchmarkFullScene().report);
  console.log(benchmarkFullScene(true).report);
  console.log(componentTimings().join("\n"));
}
