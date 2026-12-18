import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { Engine } from "../../packages/engine/src";
import { Rng } from "../../packages/engine/src/dsp/rng";
import {
  Candidates,
  MAX_RATE,
} from "../../packages/engine/src/fire/candidates";
import { createCrackle } from "../../packages/engine/src/fire/crackle";
import { createBuses, createDrive } from "../../packages/engine/src/fire/drive";
import {
  type FireEngineEvent,
  FireEventRing,
} from "../../packages/engine/src/fire/events";
import { onsetRates, SPECIES } from "../../packages/engine/src/fire/species";
import { EVENT_FLOOR } from "../../packages/engine/src/fire/trims";
import { VoicePool } from "../../packages/engine/src/fire/voices";
import { FIRE_PRESETS } from "../../packages/scene/src";
import { welchPsd } from "../../tools/fire-metrics";

type Species = keyof typeof SPECIES;
const results: Record<string, unknown> = {};
function record(key: string, value: unknown) {
  results[key] = value;
  if (process.env.F4_OUT)
    writeFileSync(
      `${process.env.F4_OUT}/event-metrics.json`,
      JSON.stringify(results, null, 2),
    );
}
function fixture(rate: number) {
  const ring = new FireEventRing(),
    d = createDrive(rate, 101, 2, false),
    b = createBuses();
  const c = createCrackle({
    rate,
    seed: 101,
    quality: 2,
    ring,
    rng: () => new Rng(0),
  });
  d.I = 1;
  d.d.eventFloor = EVENT_FLOOR;
  return { ring, d, b, c };
}
function sample(
  species: Species,
  moisture: number,
  pop = 0.5,
  intensity = 1,
  seconds = 300,
  logSize = 14,
  resin = 0.3,
) {
  const rate = 12800,
    { ring, d, b, c } = fixture(rate),
    stream = new Candidates(101, rate);
  Object.assign(d.p.fuel, { species, moisture, logSize, resin });
  d.p.burn.pop = pop;
  d.I = intensity;
  const scheduled = new Float64Array(3);
  onsetRates(d, scheduled);
  const primary = [0, 0, 0],
    energy: number[] = [],
    counts = new Float64Array(seconds);
  let pops = 0,
    sizzles = 0,
    all = 0;
  const events: FireEngineEvent[] = [];
  for (let sec = 0; sec < seconds; sec++) {
    const tickParents = new Set<number>();
    for (let t = 0; t < 3; t++) {
      const bin = stream.bin(t, sec);
      for (let i = 0; i < bin.count; i++)
        if (bin.uniforms[4 * i] < scheduled[t] / MAX_RATE[t]) {
          primary[t]++;
          if (!t) tickParents.add(bin.frames[i]);
        }
    }
    for (let j = 0; j < rate / 128; j++) {
      d.excite.count = 0;
      c.block(d);
      c.gate.step();
      c.render(d, b);
      for (let k = 0; k < d.excite.count; k++)
        if (tickParents.has(d.frame + d.excite.at[k]))
          energy.push((4 * d.excite.amp[k]) ** 2);
      events.length = 0;
      ring.drain(events);
      let hiss = 0;
      for (const e of events) {
        if (e.kind === "pop") pops++;
        if (e.kind === "sizzle") hiss++;
      }
      sizzles += hiss;
      counts[sec] += hiss + d.excite.count;
      d.frame += 128;
    }
    all += counts[sec];
  }
  // Fit nine equal log-energy bins starting at the known lower truncation.
  // Normalizing by the linear bin width measures density rather than mass.
  const minimum =
    10 ** -3.6 *
    (logSize / 14) *
    ((0.65 + 0.85 * d.p.fire.size) * SPECIES[species].body) ** 2;
  const bins = new Uint32Array(9);
  for (const e of energy) {
    const i = Math.floor(Math.log10(e / minimum) / 0.2);
    if (i >= 0 && i < bins.length) bins[i]++;
  }
  const density = Array.from(bins, (n, i) =>
    Math.log10(n / (minimum * 10 ** (0.2 * i) * (10 ** 0.2 - 1))),
  );
  const slope = density.reduce((sum, v, i) => sum + (i - 4) * 0.2 * v, 0) / 2.4;
  const mean = all / seconds;
  return {
    tick: (all - pops - sizzles) / seconds,
    pop: pops / seconds,
    sizzle: sizzles / seconds,
    primary: primary.map((x) => x / seconds),
    scheduled: [...scheduled],
    slope,
    decades: 0.5 * Math.log10(Math.max(...energy) / Math.min(...energy)),
    matchedTickRate: energy.length / seconds,
    fano: counts.reduce((sum, n) => sum + (n - mean) ** 2, 0) / seconds / mean,
  };
}
function spectrum(type: number, species: Species) {
  const d = createDrive(48000, 42, 2, false),
    pool = new VoicePool(48000, 2),
    gain = new Float64Array(128).fill(1);
  d.p.fuel.species = species;
  let centroid = 0,
    high = -Infinity;
  for (const u of [0.1, 0.35, 0.6, 0.85]) {
    const pcm = new Float64Array(4096);
    pool.start(type, 1, 0, u, d, 0);
    for (let i = 512; i < pcm.length; i += 128) {
      const bus = createBuses();
      pool.render(0, 128, gain, bus);
      pcm.set(bus.events.mid, i);
    }
    const { psd, frequencies } = welchPsd(pcm, 48000, { segment: 4096 });
    const peak = Math.max(...psd);
    high = Math.max(
      high,
      10 *
        Math.log10(
          Math.max(...psd.slice(Math.ceil(16000 / (48000 / 4096)))) / peak,
        ),
    );
    centroid +=
      psd.reduce((v, p, i) => v + p * frequencies[i], 0) /
      psd.reduce((v, p) => v + p, 0) /
      4;
  }
  return { centroid, high };
}
test("sound onsets follow species, power law, moisture, intensity and clustering", () => {
  const species = Object.fromEntries(
    (Object.keys(SPECIES) as Species[]).map((s) => [
      s,
      {
        ...sample(s, 0.05),
        tickSpectrum: spectrum(0, s),
        popSpectrum: spectrum(1, s),
      },
    ]),
  );
  record("species", species);
  expect(species.mixed.fano).toBeGreaterThan(1.2);
  expect(species.oak.tick).toBeGreaterThan(8);
  expect(species.oak.tick).toBeLessThan(25);
  expect(species.oak.pop).toBeGreaterThan(0.3);
  expect(species.oak.pop).toBeLessThan(2);
  expect(species.pine.tick / species.oak.tick).toBeGreaterThan(2.6);
  expect(species.oak.slope).toBeLessThan(species.pine.slope);
  for (const key of ["tickSpectrum", "popSpectrum"] as const) {
    expect(species.birch[key].centroid).toBeGreaterThan(
      species.pine[key].centroid,
    );
    expect(species.pine[key].centroid).toBeGreaterThan(
      species.oak[key].centroid,
    );
  }
  for (const s of Object.values(species))
    expect(s.tickSpectrum.high).toBeLessThan(-40);
  const pops = [0.2, 0.5, 0.65].map((p) => sample("mixed", 0.15, p));
  record("popSweep", pops);
  for (const s of pops) {
    expect(s.slope).toBeGreaterThan(-2.5);
    expect(s.slope).toBeLessThan(-1.5);
    expect(s.decades).toBeGreaterThan(1.5);
  }
  const wet = [0.05, 0.4, 0.8].map((w) => sample("mixed", w));
  record("moisture", wet);
  expect(wet[2].tick).toBeLessThan(8);
  expect(wet[2].tick).toBeGreaterThan(2);
  expect(wet[2].pop).toBeLessThan(0.8);
  expect(wet[2].pop).toBeGreaterThan(0.1);
  for (let i = 1; i < wet.length; i++) {
    expect(wet[i].tick).toBeLessThan(wet[i - 1].tick);
    expect(wet[i].sizzle).toBeGreaterThan(wet[i - 1].sizzle);
  }
  const kindling = sample("pine", 0.05, 0.5, 1, 300, 6, 1);
  record("kindling", kindling);
  expect(kindling.tick).toBeGreaterThan(40);
  expect(kindling.tick).toBeLessThan(100);
  const intensities = [0.2, 0.5, 0.8, 1],
    rates = intensities.map((x) => sample("mixed", 0.05, 0.5, x));
  const x = intensities.map(Math.log),
    y = rates.map((s) => Math.log(s.tick)),
    mean = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length;
  const exponent =
    x.reduce((s, n, i) => s + (n - mean(x)) * (y[i] - mean(y)), 0) /
    x.reduce((s, n) => s + (n - mean(x)) ** 2, 0);
  const error = Math.max(
    ...rates.map((s) => Math.abs(s.matchedTickRate / s.scheduled[0] - 1)),
  );
  record("intensity", { rates, exponent, error });
  expect(Math.abs(exponent - 1.5)).toBeLessThan(0.2);
  expect(error).toBeLessThan(0.25);
}, 30000);
test("each quality tier steals its oldest voice with a five millisecond release", () => {
  for (const q of [0, 1, 2] as const) {
    const pool = new VoicePool(48000, q),
      reference = new VoicePool(48000, q),
      d = createDrive(48000, 101, q, false);
    Object.assign(d.p.fuel, { species: "pine", resin: 1 });
    d.p.fire.size = d.I = d.p.burn.pop = d.p.burn.crackle = 1;
    const gain = new Float64Array(128).fill(1);
    for (let i = 0; i < 6 << q; i++)
      pool.start(3, i === 0 ? 1 : 0, 0, 0.4, d, i);
    reference.start(3, 1, 0, 0.4, d, 0);
    const first = createBuses();
    pool.render(0, 128, gain, first);
    reference.render(0, 128, gain, createBuses());
    pool.start(0, 0, 0, 0.5, d, 128);
    expect(pool.maxActive).toBe(6 << q);
    let jump = 0;
    for (let j = 0; j < 2; j++) {
      const a = createBuses(),
        b = createBuses();
      pool.render(0, 128, gain, a);
      reference.render(0, 128, gain, b);
      if (!j) jump = Math.abs(a.events.mid[0] - first.events.mid[127]);
      for (let i = 0; i < 128; i++)
        expect(a.events.mid[i]).toBeCloseTo(
          b.events.mid[i] * Math.max(0, 1 - (128 * j + i) / 240),
          8,
        );
    }
    expect(jump).toBeLessThan(0.005);
    record(`quality${q}`, { maxActive: pool.maxActive, jump, fadeFrames: 240 });
  }
});
test("director sound and stove impulses share the onset, and masks suppress both", () => {
  const { d, c, b, ring } = fixture(48000);
  d.p.burn.crackle = 0;
  d.events.count = 1;
  d.events.kind[0] = 1;
  d.events.a[0] = 0.8;
  d.events.at[0] = 127;
  c.block(d);
  c.gate.step();
  c.render(d, b);
  const events: FireEngineEvent[] = [];
  ring.drain(events);
  expect(events.map((e) => [e.kind, e.frame])).toEqual([["thump", 127]]);
  expect(d.excite.at[0]).toBe(127);
  expect(d.excite.amp[0]).toBe(0.8);
  d.events.count = 0;
  let ticks = 0;
  for (let j = 0; j < 200; j++) {
    d.frame += 128;
    d.excite.count = 0;
    c.render(d, b);
    ticks += d.excite.count;
  }
  expect(ticks).toBe(52);
  d.events.count = 1;
  d.d.eventFloor = 2;
  d.excite.count = 0;
  d.frame += 128;
  c.render(d, b);
  expect(d.excite.count).toBe(0);
  d.d.woodFraction = 0.02;
  c.block(d);
  expect(c.gate.target).toBe(0);
});
test("crackle alone stays finite below -1 dBFS in every fire preset at distance extremes", () => {
  let peak = 0;
  for (const preset of Object.values(FIRE_PRESETS))
    for (const distance of [0.3, 30]) {
      const mix = structuredClone(preset);
      mix.layers[0].params.fire.distance = distance;
      // The bed has its own level calibration; isolate the crackle contribution.
      mix.layers[0].params.burn.roar = 0;
      mix.layers[0].params.burn.hiss = 0;
      const engine = new Engine({ seed: mix.seed, sampleRate: 48000 });
      engine.setMix(mix, 0);
      const l = new Float32Array(96000),
        r = l.slice();
      engine.render(l, r, l.length);
      for (let i = 0; i < l.length; i++)
        peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
    }
  record("presetPeakDb", 20 * Math.log10(peak));
  expect(20 * Math.log10(peak)).toBeLessThan(-1);
});
test("stress rendering reuses storage and the hearth event bus retains headroom", () => {
  const { d, b, c } = fixture(48000);
  function run(blocks: number) {
    let peak = 0;
    for (let i = 0; i < blocks; i++) {
      d.excite.count = 0;
      b.events.mid.fill(0);
      b.events.side.fill(0);
      c.block(d);
      c.gate.step();
      c.render(d, b);
      d.frame += 128;
      for (let j = 0; j < 128; j++)
        peak = Math.max(
          peak,
          Math.abs(b.events.mid[j]) + Math.abs(b.events.side[j]),
        );
    }
    return peak;
  }
  d.I = d.p.fire.intensity;
  const db = 20 * Math.log10(run(11250));
  // The fire mixer bounds each channel at ±4 before the output limiter.
  expect(db).toBeLessThan(20 * Math.log10(4) - 5);
  d.I = d.p.burn.pop = d.p.burn.crackle = d.p.fuel.resin = 1;
  d.p.fuel.species = "pine";
  run(2048);
  Bun.gc(true);
  const before = process.memoryUsage();
  run(4096);
  Bun.gc(true);
  const after = process.memoryUsage();
  const heap = after.heapUsed - before.heapUsed,
    buffers = after.arrayBuffers - before.arrayBuffers;
  record("storage", { heap, buffers, hearthEventPeakDb: db });
  expect(heap).toBeLessThan(512 * 1024);
  expect(buffers).toBeLessThan(64 * 1024);
});
test("raising crackle preserves every sounded stove impulse and adds onsets", () => {
  function impulses(crackle: number) {
    const { d, b, c } = fixture(48000),
      result = new Map<string, number>();
    d.p.burn.crackle = crackle;
    for (let block = 0; block < 3750; block++) {
      d.excite.count = 0;
      c.block(d);
      c.gate.step();
      c.render(d, b);
      for (let i = 0; i < d.excite.count; i++) {
        const key = `${String(d.frame + d.excite.at[i])}/${String(d.excite.amp[i])}`;
        result.set(key, (result.get(key) ?? 0) + 1);
      }
      d.frame += 128;
    }
    return result;
  }
  const low = impulses(0.2),
    high = impulses(0.9);
  expect(high.size).toBeGreaterThan(low.size);
  expect(low.size).toBeGreaterThan(0);
  for (const [key, n] of low)
    expect(high.get(key) ?? 0).toBeGreaterThanOrEqual(n);
  record("thinning", { low: low.size, high: high.size });
});
test("stress fire preserves stereo samples across partial renders", () => {
  const mix = structuredClone(FIRE_PRESETS["fire/wood-hearth"]),
    p = mix.layers[0].params;
  p.fuel.species = "pine";
  p.fuel.resin =
    p.fire.size =
    p.fire.intensity =
    p.burn.pop =
    p.burn.crackle =
      1;
  function render(block: number) {
    const e = new Engine({ seed: mix.seed, sampleRate: 48000 });
    e.setMix(mix, 0);
    const l = new Float32Array(48000),
      r = l.slice();
    for (let i = 0; i < l.length; i += block) {
      const n = Math.min(block, l.length - i);
      e.render(l.subarray(i, i + n), r.subarray(i, i + n), n);
    }
    return [l, r];
  }
  const reference = render(128);
  for (const block of [1, 100, 1000, 4096])
    expect(render(block)).toEqual(reference);
});
