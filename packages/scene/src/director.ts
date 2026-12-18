// Stateless storm timelines and candidate events.
// Relative imports reuse the engine's DSP source without referencing its TS project.
import { exp2, LN2, sin } from "../../engine/src/dsp/math";
import { hash, Rng } from "../../engine/src/dsp/rng";
import { sha256Hex } from "./canonical";
import type { Scene } from "./model";

export const DIRECTOR_VERSION = 3;

export type DirectorSlice = { seed: number } & Pick<
  Scene["director"],
  "evolution" | "arcMin" | "loop"
>;

export type LightningCandidate = {
  t: number;
  type: "lightning";
  u: number;
  z: number;
  beta: number;
  bearing: number;
  strokes: number;
  seed: number;
};

export type GustCandidate = {
  t: number;
  type: "gust";
  u: number;
  amp: number;
  rise: number;
  fall: number;
};

type Curve = [number, number][];

export type TimelineChunk = {
  v: 1;
  dv: number;
  sliceHash: string;
  seed: number;
  t0: number;
  t1: number;
  curves: {
    intensity?: Curve;
    wobble?: Curve;
    gust?: Curve;
    tdist?: Curve;
    distance?: Curve;
    cloud?: Curve;
  };
  events: (LightningCandidate | GustCandidate)[];
};

const BIN_SECONDS = 60;
const BIN_MS = BIN_SECONDS * 1000;
const FLASH_GAP_MS = 800;
const EVENT_LAYER = 0x6576;
const GUST_LAYER = 0x67757374;
const NOISE_LAYER = 0x6e6f6973;

const quantize = (value: number, scale: number) =>
  (Math.round(value * scale) || 0) / scale;
const variate = (value: number) => quantize(value, 10000);

export function directorSlice(scene: Scene): DirectorSlice {
  const { evolution, arcMin, loop } = scene.director;
  return { seed: scene.seed, evolution, arcMin, loop };
}

export function directorSliceHash(slice: DirectorSlice): string {
  const { arcMin, evolution, loop, seed } = slice;
  return sha256Hex(JSON.stringify({ arcMin, evolution, loop, seed }));
}

/** Cubic interpolation of hashed lattice values in [-1, 1]. */
export function noise1d(seed: number, x: number): number {
  const i = Math.floor(x);
  const u = x - i;
  const left = hash(seed, NOISE_LAYER, i) / 0x80000000 - 1;
  const right = hash(seed, NOISE_LAYER, i + 1) / 0x80000000 - 1;
  return left + (right - left) * (u * u * (3 - 2 * u));
}

function poisson(rng: Rng, limit: number): number {
  let count = 0;
  let product = rng.uniform();
  while (product > limit) {
    count++;
    product *= rng.uniform();
  }
  return count;
}

// Candidates arrive at the thunder.rate maximum: 60 per minute, 1.8 per cluster.
const CANDIDATES_PER_SECOND = 1;
const PARENT_LIMIT = exp2(
  (-BIN_SECONDS * CANDIDATES_PER_SECOND) / (1.8 * LN2),
);
const CLUSTER_LIMIT = exp2(-0.8 / LN2);
const STROKE_LIMIT = exp2(-2 / LN2);
const GUST_LIMIT = exp2(-5 / LN2);

function acceptance(rng: Rng): number {
  return Math.min(0.9999, variate(rng.uniform()));
}

export function* lightningClusters(seed: number, bin: number) {
  const rng = new Rng(hash(seed, EVENT_LAYER, bin));
  const parents = poisson(rng, PARENT_LIMIT);
  for (let parent = 0; parent < parents; parent++) {
    const start = bin * BIN_MS + Math.floor(rng.uniform() * BIN_MS);
    const count = 1 + poisson(rng, CLUSTER_LIMIT);
    const offsets = Array.from({ length: count }, () =>
      Math.round(rng.exponential(8) * 1000),
    ).sort((a, b) => a - b);
    const cluster: LightningCandidate[] = [];
    let earliest = 0;
    for (const [index, offset] of offsets.entries()) {
      // Reserve room for the remaining flashes while capping leakage at one bin.
      const latest = BIN_MS - (count - index - 1) * FLASH_GAP_MS;
      const at = Math.min(latest, Math.max(earliest, offset));
      earliest = at + FLASH_GAP_MS;
      const u = acceptance(rng);
      const z = variate(rng.normal());
      // The median of three independent uniforms has distribution Beta(2, 2).
      const a = rng.uniform();
      const b = rng.uniform();
      const c = rng.uniform();
      cluster.push({
        t: (start + at) / 1000,
        type: "lightning",
        u,
        z,
        beta: variate(a + b + c - Math.min(a, b, c) - Math.max(a, b, c)),
        bearing: variate(2 * rng.uniform() - 1),
        strokes: Math.min(6, 1 + poisson(rng, STROKE_LIMIT)),
        seed: rng.uint32(),
      });
    }
    yield cluster;
  }
}

function* gustCandidates(seed: number, bin: number): Generator<GustCandidate> {
  const rng = new Rng(hash(seed, GUST_LAYER, bin));
  const count = poisson(rng, GUST_LIMIT);
  for (let i = 0; i < count; i++) {
    yield {
      t: (bin * BIN_MS + Math.floor(rng.uniform() * BIN_MS)) / 1000,
      type: "gust",
      u: acceptance(rng),
      amp: variate(0.3 + 0.7 * rng.uniform()),
      rise: quantize(1 + 2 * rng.uniform(), 1000),
      fall: quantize(2 + 4 * rng.uniform(), 1000),
    };
  }
}

function stormProfile(slice: DirectorSlice, t: number): [number, number] {
  const { seed, evolution, loop } = slice;
  const arc = slice.arcMin * 60;
  switch (evolution) {
    case "static":
      return [1, 1];
    case "building": {
      const u = Math.max(0, Math.min(1, t / arc));
      return [0.35 + 0.65 * u * u * (3 - 2 * u), 1.6 - 0.6 * u];
    }
    case "passing": {
      const period = 1.4 * arc;
      const n = Math.floor(t / period);
      const u = (t - n * period) / arc;
      if ((!loop && n !== 0) || u > 1) return [0.3, 1.6];
      const peak = 0.9 * (0.75 + 0.5 * (hash(seed, 0x7065616b, n) / 2 ** 32));
      const wave = sin(Math.PI * u);
      return [0.3 + peak * wave * wave, 1.6 - 1.2 * wave];
    }
    case "random": {
      let m = exp2((0.35 * noise1d(seed, t / 90)) / LN2);
      const bin = Math.floor(t / BIN_SECONDS);
      // A late start and 120 s duration can carry a cell into the second following bin.
      for (let b = bin - 2; b <= bin; b++) {
        const cell = hash(seed, 0x63656c6c, b);
        if (cell >= 2 ** 29) continue;
        const rng = new Rng(cell);
        const start = BIN_SECONDS * (b + rng.uniform());
        const duration = 60 + 60 * rng.uniform();
        const u = (t - start) / duration;
        if (u > 0 && u < 1) m += 0.5 * sin(Math.PI * u) ** 2;
      }
      m = Math.max(0.3, Math.min(1.6, m));
      return [m, Math.max(0.4, Math.min(1.6, 1.2 - 0.4 * (m - 1)))];
    }
  }
}

function* gridTimes(t0: number, t1: number, step: number) {
  for (
    let t = Math.ceil((t0 - step) / step) * step;
    t <= t1 + step;
    t += step
  ) {
    yield t || 0;
  }
}

function sampleCurve(
  t0: number,
  t1: number,
  step: number,
  sample: (t: number) => number,
): Curve {
  return Array.from(gridTimes(t0, t1, step), (t) => [
    t,
    quantize(sample(t), 1000),
  ]);
}

export function director(
  slice: DirectorSlice,
  fromSec: number,
  durSec: number,
): TimelineChunk {
  if (!Number.isFinite(fromSec) || !Number.isFinite(durSec) || durSec < 0) {
    throw new RangeError("Expected a finite time window");
  }
  const { seed } = slice;
  const t0 = quantize(fromSec, 1000);
  const t1 = quantize(fromSec + durSec, 1000);
  if (!Number.isFinite(t1))
    throw new RangeError("Expected a finite time window");
  const firstBin = Math.floor(t0 / BIN_SECONDS);
  const lastBin = Math.floor(t1 / BIN_SECONDS);
  const events: TimelineChunk["events"] = [];
  for (let bin = firstBin - 1; bin <= lastBin; bin++) {
    for (const cluster of lightningClusters(seed, bin)) {
      for (const flash of cluster) {
        if (flash.t >= t0 && flash.t < t1) events.push(flash);
      }
    }
    if (bin >= firstBin) {
      for (const gust of gustCandidates(seed, bin)) {
        if (gust.t >= t0 && gust.t < t1) events.push(gust);
      }
    }
  }
  events.sort((a, b) => a.t - b.t);
  const tdist: Curve = [];
  const distance: Curve = [];
  const intensity: Curve = [];
  for (const t of gridTimes(t0, t1, 3)) {
    const [m, thunderDistance] = stormProfile(slice, t);
    tdist.push([t, quantize(thunderDistance, 1000)]);
    distance.push([t, quantize(0.3 * (1 - m), 1000)]);
    intensity.push([t, quantize(m, 1000)]);
  }
  return {
    v: 1,
    dv: DIRECTOR_VERSION,
    sliceHash: directorSliceHash(slice),
    seed,
    t0,
    t1,
    curves: {
      intensity,
      tdist,
      distance,
      wobble: sampleCurve(t0, t1, 2, (t) =>
        Math.max(
          -1,
          Math.min(
            1,
            0.65 * noise1d(seed + 2, t / 23) + 0.35 * noise1d(seed + 3, t / 7),
          ),
        ),
      ),
      gust: sampleCurve(t0, t1, 1, (t) =>
        Math.max(0, Math.min(1, 0.5 + 0.5 * noise1d(seed + 1, t / 6))),
      ),
      // Cloud cover maps 45-second lattice noise from [-1, 1] to [0, 1].
      cloud: sampleCurve(
        t0,
        t1,
        5,
        (t) => 0.5 + 0.5 * noise1d(seed + 4, t / 45),
      ),
    },
    events,
  };
}
