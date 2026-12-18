// Motor line contrast, regular simulated crackle and sample-timed thermostat clicks.
import { expect, test } from "bun:test";
import { hash, Rng } from "../../packages/engine/src/dsp/rng";
import { createBuses, createDrive } from "../../packages/engine/src/fire/drive";
import { createElectric } from "../../packages/engine/src/fire/electric";
import {
  type FireEngineEvent,
  FireEventRing,
} from "../../packages/engine/src/fire/events";
import { Engine } from "../../packages/engine/src/index";
import {
  FIRE_PRESETS,
  fireDirector,
  fireSlice,
} from "../../packages/scene/src/index";
import {
  detectEvents,
  envelopeAutocorr,
  eventTimingPeak,
  fanoFactor,
  toMono,
  welchPsd,
  windowCrossCorr,
} from "../../tools/fire-metrics";
import { percentile } from "./loudness";

const rate = 48000;

function preset(id: "fire/electric-flame" | "fire/gas-log") {
  const scene = FIRE_PRESETS[id];
  const engine = new Engine({
    sampleRate: rate,
    seed: scene.seed,
    debugFinite: true,
  });
  engine.setMix(scene, 0);
  const left = new Float32Array(9 * rate),
    right = left.slice();
  engine.render(left, right, left.length);
  return toMono(left.subarray(rate), right.subarray(rate));
}

function signature(samples: Float64Array) {
  const { psd, binHz } = welchPsd(samples, rate, { segment: 32768 });
  const prominence = [100, 200, 300].map((hz) => {
    const k = Math.round(hz / binHz);
    const floor = [...psd.slice(k - 10, k - 4), ...psd.slice(k + 5, k + 11)];
    return 10 * Math.log10(psd[k] / percentile(floor, 0.5));
  });
  let total = 0,
    high = 0;
  for (let i = 0; i < psd.length; i++) {
    total += psd[i];
    if (i * binHz >= 3000 && i * binHz <= 9000) high += psd[i];
  }
  return { prominence, highShare: 10 * Math.log10(high / total) };
}

test("electric motor lines and high-frequency share distinguish the fuel presets", () => {
  const electric = preset("fire/electric-flame");
  const motor = signature(electric),
    gas = signature(preset("fire/gas-log"));
  for (let k = 0; k < 3; k++) {
    expect(motor.prominence[k] - gas.prominence[k]).toBeGreaterThan(15);
  }
  expect(gas.highShare - motor.highShare).toBeGreaterThan(6);
  const { times } = detectEvents(electric, rate);
  expect(times.length / 8).toBeWithin(2.7, 3.3);
  expect(fanoFactor(times, { duration: 8 })).toBeLessThan(0.8);
});

test("electric motor and speaker ticks avoid repeating five-second envelopes", () => {
  const scene = FIRE_PRESETS["fire/electric-flame"];
  const seconds = 60;
  const engine = new Engine({ sampleRate: rate, seed: scene.seed });
  engine.setMix(scene, 0);
  engine.pushFireTimeline(
    fireDirector(fireSlice(scene.seed, scene.layers[0].params), 0, seconds),
  );
  const left = new Float32Array(seconds * rate),
    right = new Float32Array(left.length);
  engine.render(left, right, left.length);
  const mono = toMono(left, right);
  expect(envelopeAutocorr(mono, rate).peak).toBeLessThanOrEqual(0.3);
  expect(windowCrossCorr(mono, rate)).toBeLessThan(0.2);
  const { times } = detectEvents(mono, rate);
  expect(eventTimingPeak(times, seconds)).toBeLessThanOrEqual(0.3);
}, 30000);

test("thermostat relay emits at the start of its audible 1.8 ms click", () => {
  const rate = 16000,
    ring = new FireEventRing(),
    bus = createBuses(),
    drive = createDrive(rate, 42, 2, true);
  const electric = createElectric({
    seed: 42,
    rate,
    quality: 2,
    ring,
    rng: (offset, index) => new Rng(hash(42, offset, index)),
  });
  drive.p.fuel.electric = drive.I = 1;
  drive.p.burn.crackle = 0;
  const events: FireEngineEvent[] = [];
  let first = -1,
    last = -1;
  for (
    drive.frame = Math.floor((22 * rate) / 128) * 128;
    drive.frame < 58 * rate;
    drive.frame += 128
  ) {
    drive.timeSec = drive.frame / rate;
    bus.events.mid.fill(0);
    electric.block(drive);
    electric.gate.step();
    electric.render(drive, bus);
    ring.drain(events);
    for (let i = 0; i < 128; i++)
      if (bus.events.mid[i] !== 0) {
        if (first === -1) first = drive.frame + i;
        last = drive.frame + i;
      }
  }
  expect(events).toHaveLength(1);
  expect(events[0].kind).toBe("relay");
  expect(events[0].frame).toBe(first);
  expect((last - first + 1) / rate).toBeWithin(0.001, 0.002);
});
