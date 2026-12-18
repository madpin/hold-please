// Timeline determinism, boundary, distribution, and engine acceptance tests.
import { expect, test } from "bun:test";
import { hash, Rng } from "../../engine/src/dsp/rng";
import { acceptStrike } from "../../engine/src/thunder/strike";
import { lightningClusters } from "./director";
import {
  createDefaultScene,
  DIRECTOR_VERSION,
  director,
  directorSlice,
  directorSliceHash,
  type LightningCandidate,
  noise1d,
  type TimelineChunk,
} from "./index";

const seeds = [1, 42, 9182, 0xffff_ffff];
const hour = 3600;
const sliceFor = (seed: number) => directorSlice(createDefaultScene(seed));
const flashes = (chunk: TimelineChunk) =>
  chunk.events.filter((event) => event.type === "lightning");

test("noise is deterministic, bounded, continuous, and varies", () => {
  const values = Array.from({ length: 101 }, (_, i) => noise1d(42, i / 5 - 10));
  expect(new Set(values).size).toBe(values.length);
  for (const [i, value] of values.entries()) {
    const x = i / 5 - 10;
    expect(noise1d(42, x)).toBe(value);
    expect(value).toBeGreaterThanOrEqual(-1);
    expect(value).toBeLessThanOrEqual(1);
    expect(Math.abs(noise1d(42, x + 0.0001) - value)).toBeLessThan(0.00031);
  }
  expect(noise1d(43, 0)).not.toBe(noise1d(42, 0));
});

test("timeline identity and JSON round trip are deterministic", () => {
  const slice = sliceFor(42);
  const chunk = director(slice, -0.75, 301.25);
  expect(chunk).toMatchObject({
    v: 1,
    dv: DIRECTOR_VERSION,
    seed: 42,
    sliceHash: directorSliceHash(slice),
    t0: -0.75,
    t1: 300.5,
  });
  expect(chunk).toEqual(director(slice, -0.75, 301.25));
  expect(JSON.parse(JSON.stringify(chunk))).toEqual(chunk);
  expect(chunk.events).not.toEqual(
    director(sliceFor(43), -0.75, 301.25).events,
  );
});

const curveNames = [
  "intensity",
  "tdist",
  "distance",
  "wobble",
  "gust",
  "cloud",
] as const;

function interpolate(points: [number, number][], t: number) {
  const index = points.findIndex(([time]) => time >= t);
  const [rightT, right] = points[index];
  if (rightT === t) return right;
  const [leftT, left] = points[index - 1];
  return left + ((right - left) * (t - leftT)) / (rightT - leftT);
}

function expectPartition(
  seed: number,
  from: number,
  split: number,
  to: number,
) {
  const slice = sliceFor(seed);
  const whole = director(slice, from, to - from);
  const parts = [
    director(slice, from, split - from),
    director(slice, split, to - split),
  ];
  expect(parts.flatMap(({ events }) => events)).toEqual(whole.events);
  for (const part of parts) {
    for (const event of part.events) {
      expect(event.t >= part.t0 && event.t < part.t1).toBe(true);
    }
    for (const name of curveNames) {
      const curve = part.curves[name] ?? [];
      const wholeCurve = whole.curves[name] ?? [];
      const step = wholeCurve[1][0] - wholeCurve[0][0];
      expect(curve).toEqual(
        wholeCurve.filter(([t]) => t >= part.t0 - step && t <= part.t1 + step),
      );
      for (let i = 0; i <= 97; i++) {
        const t = part.t0 + ((part.t1 - part.t0) * i) / 97;
        expect(interpolate(curve, t)).toBe(interpolate(wholeCurve, t));
      }
    }
  }
}

test("aligned and off-grid partitions preserve events and interpolation", () => {
  for (const seed of seeds) {
    for (const split of [0, 60, 299.5, 300, 301.2, 360]) {
      expectPartition(seed, -15.75, split, 600);
    }
  }
});

test("previous-bin flashes survive a split exactly at a leaking flash", () => {
  for (let seed = 0; seed < 100; seed++) {
    for (const cluster of lightningClusters(seed, 0)) {
      const leaking = cluster.filter(({ t }) => t >= 60);
      if (cluster[0].t >= 60 || leaking.length < 2) continue;
      const split = leaking[1].t;
      const slice = sliceFor(seed);
      expectPartition(seed, 60, split, 120);
      expect(director(slice, 60, split - 60).events).toContainEqual(leaking[0]);
      const afterLeak = (Math.round(leaking[0].t * 1000) + 1) / 1000;
      const right = director(slice, afterLeak, 120 - afterLeak);
      expect(right.events).not.toContainEqual(leaking[0]);
      expect(right.events).toContainEqual(leaking[1]);
      return;
    }
  }
  throw new Error("No cluster crossed the bin boundary in the seed search");
});

test("hourly lightning and gust counts follow the configured rates", () => {
  // For N = 1 + Poisson(0.8), E[N²] = Var(N) + E[N]² = 0.8 + 1.8².
  const flashSigma = Math.sqrt((hour * 1 * (0.8 + 1.8 ** 2)) / 1.8);
  const expectedGusts = 5 * (hour / 60);
  for (const seed of seeds) {
    const chunk = director(sliceFor(seed), 0, hour);
    const lightning = flashes(chunk).length;
    expect(Math.abs(lightning - hour * 1)).toBeLessThan(4 * flashSigma);
    expect(
      Math.abs(chunk.events.length - lightning - expectedGusts),
    ).toBeLessThan(4 * Math.sqrt(expectedGusts));
  }
});

test("flash gaps hold within clusters, including at the offset cap", () => {
  let minGapMs = Infinity;
  let minClusterGapMs = Infinity;
  for (const seed of seeds) {
    const timeline = flashes(director(sliceFor(seed), 0, hour));
    for (let i = 1; i < timeline.length; i++) {
      minGapMs = Math.min(
        minGapMs,
        Math.round((timeline[i].t - timeline[i - 1].t) * 1000),
      );
    }
    for (let bin = -1; bin < hour / 60; bin++) {
      for (const cluster of lightningClusters(seed, bin)) {
        expect(cluster[cluster.length - 1].t).toBeLessThan((bin + 2) * 60);
        for (let i = 1; i < cluster.length; i++) {
          const gap = Math.round((cluster[i].t - cluster[i - 1].t) * 1000);
          minClusterGapMs = Math.min(minClusterGapMs, gap);
        }
      }
    }
  }
  console.info(
    `Minimum lightning gap: ${minClusterGapMs} ms within a cluster, ${minGapMs} ms across the timeline`,
  );
  expect(minClusterGapMs).toBeGreaterThanOrEqual(800);
});

test("engine acceptance tracks effective rate and is monotonic", () => {
  const scene = createDefaultScene(42);
  const candidates = flashes(director(directorSlice(scene), 0, 12 * hour));
  const accept = (event: LightningCandidate, rate: number, intensity: number) =>
    acceptStrike(
      event,
      { ...scene, thunder: { ...scene.thunder, rate } },
      intensity,
    );
  expect(
    candidates
      .slice(
        0,
        candidates.findIndex(({ t }) => t >= hour),
      )
      .some((event) => accept(event, 0, 1)),
  ).toBe(false);

  const minutes = 12 * 60;
  const parents = (minutes * 60) / 1.8;
  for (const [rate, intensity] of [
    [1, 0.5],
    [4, 0.6],
    [8, 0.8],
    [12, 1],
    [30, 1],
    [60, 1],
    [60, 0.8],
    [6, 0],
  ]) {
    const gain = Math.max(0.05, Math.min(2.5, (intensity / 0.6) ** 2));
    const expected = minutes * Math.min(60, rate * gain);
    const p = Math.min(60, rate * gain) / 60;
    // Thinning a cluster scales E[N] by p and E[N(N-1)] by p².
    const sigma = Math.sqrt(expected + parents * p * p * (2 * 0.8 + 0.8 ** 2));
    const accepted = candidates.filter((event) =>
      accept(event, rate, intensity),
    );
    expect(Math.abs(accepted.length - expected)).toBeLessThan(4 * sigma);
    expect(accepted.every((event) => accept(event, 60, intensity))).toBe(true);
    expect(
      candidates.every(
        (event) =>
          !accept(event, rate / 2, intensity) || accept(event, rate, intensity),
      ),
    ).toBe(true);
  }
});

function moments(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return { mean, variance };
}

test("lightning variates have the expected distributions", () => {
  const candidates = seeds.flatMap((seed) =>
    flashes(director(sliceFor(seed), 0, 2 * hour)),
  );
  const z = moments(candidates.map(({ z }) => z));
  expect(Math.abs(z.mean)).toBeLessThan(0.04);
  expect(Math.abs(Math.sqrt(z.variance) - 1)).toBeLessThan(0.04);
  const beta = moments(candidates.map(({ beta }) => beta));
  expect(Math.abs(beta.mean - 0.5)).toBeLessThan(0.01);
  expect(Math.abs(beta.variance - 0.05)).toBeLessThan(0.003);
  const bearings = Array<number>(10).fill(0);
  for (const { bearing, strokes } of candidates) {
    bearings[Math.min(9, Math.floor((bearing + 1) * 5))]++;
    expect(Number.isInteger(strokes) && strokes >= 1 && strokes <= 6).toBe(
      true,
    );
  }
  const bucketMean = candidates.length / 10;
  for (const count of bearings) {
    expect(Math.abs(count - bucketMean)).toBeLessThan(
      4 * Math.sqrt(bucketMean * 0.9),
    );
  }
  expect(
    Math.abs(moments(candidates.map(({ strokes }) => strokes)).mean - 3),
  ).toBeLessThan(0.08);
});

test("curves and candidates stay in range and on the quantization grid", () => {
  const chunk = director(sliceFor(42), 0.1234, 300.3211);
  const onGrid = (n: number, scale: number) =>
    expect(Math.abs(n * scale - Math.round(n * scale))).toBeLessThan(1e-8);
  onGrid(chunk.t0, 1000);
  onGrid(chunk.t1, 1000);
  expect(Object.keys(chunk.curves).sort()).toEqual([...curveNames].sort());
  for (const name of curveNames) {
    for (const [t, value] of chunk.curves[name] ?? []) {
      onGrid(t, 1000);
      onGrid(value, 1000);
      const ranges = {
        wobble: [-1, 1],
        gust: [0, 1],
        cloud: [0, 1],
        intensity: [0.3, 1.6],
        tdist: [0.4, 1.6],
        distance: [-0.3, 0.3],
      };
      expect(value).toBeGreaterThanOrEqual(ranges[name][0]);
      expect(value).toBeLessThanOrEqual(ranges[name][1]);
    }
  }
  for (const event of chunk.events) {
    onGrid(event.t, 1000);
    onGrid(event.u, 10000);
    expect(event.u >= 0 && event.u < 1).toBe(true);
    if (event.type === "lightning") {
      for (const value of [event.z, event.beta, event.bearing])
        onGrid(value, 10000);
      expect(event.beta >= 0 && event.beta <= 1).toBe(true);
      expect(Math.abs(event.bearing)).toBeLessThanOrEqual(1);
    } else {
      onGrid(event.amp, 10000);
      onGrid(event.rise, 1000);
      onGrid(event.fall, 1000);
      expect(event.amp >= 0.3 && event.amp <= 1).toBe(true);
      expect(event.rise >= 1 && event.rise <= 3).toBe(true);
      expect(event.fall >= 2 && event.fall <= 6).toBe(true);
    }
  }
});

test("only seed and the director slice fields affect the slice hash", () => {
  const scene = createDefaultScene(42);
  const slice = directorSlice(scene);
  const hash = directorSliceHash(slice);
  scene.rain.intensity = 0.9;
  scene.thunder.rate = 12;
  scene.wind.speed = 1;
  scene.director.windCoupling = 0;
  expect(directorSlice(scene)).toEqual(slice);
  expect(directorSliceHash(directorSlice(scene))).toBe(hash);
  expect(
    directorSliceHash({
      loop: slice.loop,
      arcMin: slice.arcMin,
      evolution: slice.evolution,
      seed: slice.seed,
    }),
  ).toBe(hash);
  for (const overrides of [
    { seed: 43 },
    { evolution: "passing" },
    { arcMin: 120 },
    { loop: false },
  ] as const) {
    expect(directorSliceHash({ ...slice, ...overrides })).not.toBe(hash);
  }
});

test("300-second timeline generation fits the runtime and JSON budgets", () => {
  const slice = sliceFor(42);
  const bytes = Buffer.byteLength(JSON.stringify(director(slice, 0, 300)));
  const start = performance.now();
  for (let i = 0; i < 50; i++) director(slice, i * 300, 300);
  const average = (performance.now() - start) / 50;
  console.info(
    `300-second timeline: ${bytes} bytes, ${average.toFixed(3)} ms average over 50 runs`,
  );
  expect(bytes).toBeGreaterThan(12000);
  expect(bytes).toBeLessThan(80000);
  expect(average).toBeLessThan(10);
});

test("rejects windows that are not finite or are negative", () => {
  const slice = sliceFor(42);
  for (const [from, dur] of [
    [0, Number.POSITIVE_INFINITY],
    [Number.NaN, 10],
    [Number.POSITIVE_INFINITY, 1],
    [0, -1],
  ] as const) {
    expect(() => director(slice, from, dur)).toThrow(RangeError);
  }
});

test("static is neutral and building rises smoothly and holds at the arc end", () => {
  const slice = { ...sliceFor(42), arcMin: 5 };
  for (const evolution of ["static", "building", "random"] as const) {
    const curves = director(
      { ...slice, evolution, loop: false },
      0,
      600,
    ).curves;
    expect(
      director({ ...slice, evolution, loop: true }, 0, 600).curves,
    ).toEqual(curves);
    if (evolution === "static") {
      expect(curves.intensity?.every(([, m]) => m === 1)).toBe(true);
      expect(curves.tdist?.every(([, d]) => d === 1)).toBe(true);
      expect(curves.distance?.every(([, d]) => d === 0)).toBe(true);
    }
    if (evolution === "building") {
      for (const [t, m] of curves.intensity ?? []) {
        const u = Math.max(0, Math.min(1, t / 300));
        expect(m).toBeCloseTo(0.35 + 0.65 * u ** 2 * (3 - 2 * u), 3);
      }
    }
  }
});

test("looped passing seeks directly to the seeded cell at three hours", () => {
  const slice = { ...sliceFor(42), evolution: "passing" as const, arcMin: 6 };
  const t = 3 * hour;
  const n = Math.floor(t / 504);
  const u = (t - n * 504) / 360;
  const peak = 0.9 * (0.75 + (0.5 * hash(slice.seed, 0x7065616b, n)) / 2 ** 32);
  const direct = director({ ...slice, loop: true }, t, 3).curves;
  expect(interpolate(direct.intensity ?? [], t)).toBeCloseTo(
    0.3 + peak * Math.sin(Math.PI * u) ** 2,
    3,
  );
  expect(interpolate(direct.tdist ?? [], t)).toBeCloseTo(
    1.6 - 1.2 * Math.sin(Math.PI * u),
    3,
  );
  const once = director({ ...slice, loop: false }, t, 3).curves;
  expect(once.intensity?.every(([, m]) => m === 0.3)).toBe(true);
  expect(once.tdist?.every(([, d]) => d === 1.6)).toBe(true);
});

test("random profile agrees with cells accumulated forward across bins", () => {
  const bins = 1440;
  const slice = sliceFor(42);
  const cells: { start: number; duration: number }[] = [];
  for (let b = -3; b <= bins; b++) {
    const seed = hash(slice.seed, 0x63656c6c, b);
    if (seed >= 2 ** 29) continue;
    const rng = new Rng(seed);
    cells.push({
      start: 60 * (b + rng.uniform()),
      duration: 60 + 60 * rng.uniform(),
    });
  }
  expect(Math.abs(cells.length - bins / 8)).toBeLessThan(
    4 * Math.sqrt((bins * 7) / 64),
  );
  let index = 0;
  for (let b = 0; b < bins; b += 10) {
    const points = director(slice, b * 60, 600).curves.intensity ?? [];
    for (const [t, m] of points) {
      if (t < b * 60 || t >= (b + 10) * 60) continue;
      while (
        index < cells.length &&
        cells[index].start + cells[index].duration < t
      )
        index++;
      let total = Math.exp(0.35 * noise1d(slice.seed, t / 90));
      for (let j = index; j < cells.length && cells[j].start < t; j++) {
        const u = (t - cells[j].start) / cells[j].duration;
        if (u < 1) total += 0.5 * Math.sin(Math.PI * u) ** 2;
      }
      expect(Math.abs(m - Math.max(0.3, Math.min(1.6, total)))).toBeLessThan(
        0.000501,
      );
    }
  }
});

test("rates up to 12 keep the former strikes per minute, and 60 caps at 60", () => {
  const scene = createDefaultScene(42);
  const accepted = (rate: number, intensity: number, chunks: number) => {
    let total = 0;
    for (let i = 0; i < chunks; i++)
      for (const event of flashes(director(directorSlice(scene), i * 300, 300)))
        if (
          acceptStrike(
            event,
            { ...scene, thunder: { ...scene.thunder, rate } },
            intensity,
          )
        )
          total++;
    return total / (chunks * 5);
  };
  // 24 chunks of 5 minutes; strikes/min = rate x gain (0.6 intensity is unity).
  for (const rate of [3, 6, 12])
    expect(Math.abs(accepted(rate, 0.6, 24) - rate)).toBeLessThan(
      0.25 * rate + 0.5,
    );
  const capped = accepted(60, 1, 24);
  expect(capped).toBeLessThanOrEqual(65);
  expect(capped).toBeGreaterThan(50);
});

test("the director version is 3", () => {
  expect(DIRECTOR_VERSION).toBe(3);
});
