// Stateless fire timeline. fireSlice selects the inputs to fireSliceHash and fireDirector.
// Burn is relative: sleep starts at cycle zero's peak and the engine applies fire.intensity.
// Kindle ignites every fuel at zero; the engine chooses the sound. Clock and night are continuous.
// Tended relights ignore foley.poker; extra stirs use its 10-to-4 minute mean gap
// only in tended mode, preserving steady drift and monotonic sleep.
// Kindle takes 30 + 75(size + moisture) seconds, stretching early phases on short arcs.
// Log mass is 0.25 + 0.6(normalised log size). Refills ease in during growth.
// Eight predecessor cycles bound the
// omitted mass by 0.15^8. Sleep mass follows relative burn; steady mass holds its initial load.
// Heat tau = 20 + 50(size + mass). Each 300 s block warms both lags for 720 s
// (maximum heat error exp(-6)). Before zero the initial fuel and burn are held.
// Gust interpolates uniform 30 s knots (about one upward crossing per three minutes).
import { hash, Rng } from "../../../engine/src/dsp/rng";
import { sha256Hex } from "../canonical";
import { noise1d } from "../director";
import {
  FIRE_DIRECTOR_VERSION,
  type FireDirectorEvent,
  type FireTimelineChunk,
} from "./chunk";
import type { FireParams } from "./params";

export const FIRE_CHUNK_SECONDS = 300;

export type FireDirectorSlice = {
  seed: number;
  mode: "tended" | "steady" | "sleep";
  start: "kindle" | "burning" | "embers";
  arcMin: number;
  logs: number;
  collapse: number;
  sleepMin: number;
  size: number;
  logSize: number;
  moisture: number;
  housing: FireParams["fire"]["housing"];
  poker: number;
  kettle: number;
  clock: number;
  purr: number;
  night: number;
};

export function fireSlice(seed: number, params: FireParams): FireDirectorSlice {
  const { mode, start, arcMin, logs, collapse, sleepMin } = params.life;
  const { size, housing } = params.fire;
  const { logSize, moisture } = params.fuel;
  const { poker, kettle, clock, purr, night } = params.foley;
  return {
    seed,
    mode,
    start,
    arcMin,
    logs,
    collapse,
    sleepMin,
    size,
    logSize,
    moisture,
    housing,
    poker,
    kettle,
    clock,
    purr,
    night,
  };
}

export function fireSliceHash(slice: FireDirectorSlice): string {
  const {
    seed,
    mode,
    start,
    arcMin,
    logs,
    collapse,
    sleepMin,
    size,
    logSize,
    moisture,
    housing,
    poker,
    kettle,
    clock,
    purr,
    night,
  } = slice;
  return sha256Hex(
    JSON.stringify({
      seed,
      mode,
      start,
      arcMin,
      logs,
      collapse,
      sleepMin,
      size,
      logSize,
      moisture,
      housing,
      poker,
      kettle,
      clock,
      purr,
      night,
    }),
  );
}

const milli = (v: number) => (Math.round(v * 1000) || 0) / 1000;
const level = (v: number) => (Math.round(v * 200) || 0) / 200;
const smooth = (x: number) => x * x * (3 - 2 * x);
const mix = (a: number, b: number, x: number) => a + (b - a) * x;
const order = {
  logAdded: 0,
  collapse: 1,
  poker: 2,
  flare: 3,
  ignite: 4,
  kettle: 5,
  purr: 6,
  steam: 7,
};

export function fireDirector(
  s: FireDirectorSlice,
  fromSec: number,
  durSec: number,
): FireTimelineChunk {
  const t0 = milli(fromSec);
  const t1 = milli(fromSec + durSec);
  if (
    !Number.isFinite(fromSec) ||
    !Number.isFinite(durSec) ||
    !Number.isSafeInteger(Math.round(fromSec * 1000)) ||
    !Number.isSafeInteger(Math.round((fromSec + durSec) * 1000)) ||
    durSec < 0
  )
    throw new RangeError("Expected a finite time window");

  const first = Math.ceil(t0 - 1) || 0;
  const last = Math.floor(t1 + 1);
  const period = s.arcMin * 60;
  const offset =
    (s.start === "burning" ? 0.4 : s.start === "embers" ? 0.9 : 0) * period;
  const cycleIndex = (t: number) => Math.floor((t + offset) / period);
  const phase = (t: number) => ((t + offset) % period) / period;
  const depth = Math.max(0.08, 0.1 + 0.5 * s.logs);
  const logSize = (s.logSize - 4) / 36;
  const logMass = mix(0.25, 0.85, logSize);
  const cycle = (k: number) => {
    const rng = new Rng(hash(s.seed, 0x60, k));
    return {
      peak: mix(0.75, 1, rng.uniform()),
      steady: mix(0.5, 0.8, rng.uniform()),
      log: rng.uniform() < 0.3 + 0.7 * s.logs,
    };
  };
  const initial = cycle(0);
  const sleepEnd = s.sleepMin * 60;
  const sleepRate = Math.log(initial.peak / 0.08) / sleepEnd;
  const sleepBurn = (t: number) =>
    t >= sleepEnd ? 0.08 : initial.peak * Math.exp(-t * sleepRate);
  const driftPeriod = 180 + (300 * hash(s.seed, 0x70, 0)) / 2 ** 32;
  const drift = (t: number) => 0.06 * noise1d(s.seed, t / driftPeriod);
  const gust = (t: number) => level(0.5 + 0.5 * noise1d(s.seed + 1, t / 30));
  const events: FireDirectorEvent[] = [];
  const emit = (event: FireDirectorEvent) => {
    if (event.t >= t0 && event.t < t1) events.push(event);
  };
  if (s.start === "kindle") emit({ t: 0, kind: "ignite" });
  if (s.mode === "tended") {
    for (
      let k = Math.max(1, cycleIndex(t0) - 1);
      k <= cycleIndex(t1) + 1;
      k++
    ) {
      const t = milli(k * period - offset);
      emit(
        cycle(k).log
          ? { t, kind: "logAdded", size: milli(logSize) }
          : { t, kind: "poker" },
      );
    }
  }

  const embers = (t: number) =>
    s.mode === "sleep" ? t >= sleepEnd : s.mode === "tended" && phase(t) >= 0.9;
  const stirs = new Map<number, { t: number; dur: number; amp: number }>();
  const anchor = Math.floor(first / FIRE_CHUNK_SECONDS) * FIRE_CHUNK_SECONDS;
  for (
    let bin = Math.max(0, Math.floor((anchor - 750) / 60));
    bin <= Math.floor(last / 60);
    bin++
  ) {
    const rngFor = (tag: number) => new Rng(hash(s.seed, 0x60 + tag, bin));
    const time = (rng: Rng) =>
      bin * 60 + Math.floor(rng.uniform() * 60000) / 1000;
    if (s.mode === "tended" && s.poker > 0) {
      const rng = rngFor(3);
      if (rng.uniform() < 1 / (10 - 6 * s.poker)) {
        const t = time(rng);
        if (!embers(t)) {
          stirs.set(bin, {
            t,
            dur: mix(10, 30, rng.uniform()),
            amp: mix(0.1, 0.25, rng.uniform()),
          });
          emit({ t, kind: "poker" });
        }
      }
    }
    if (bin * 60 + 60 <= t0 || bin * 60 >= t1) continue;
    if (s.collapse > 0) {
      const rng = rngFor(2);
      // Unit-rate exponential interarrivals in minutes, thinned at the candidate time.
      const interval = () => -Math.log(1 - rng.uniform());
      for (let x = interval(); x < 1; x += interval()) {
        const at = (bin + x) * 60;
        const rise =
          s.mode === "sleep"
            ? (initial.peak - sleepBurn(at)) / (initial.peak - 0.08)
            : s.mode === "steady"
              ? 0
              : smooth(Math.max(0, Math.min(1, (phase(at) - 0.7) / 0.2)));
        if (rng.uniform() < s.collapse * mix(1 / 15, 1, rise)) {
          const maximum = s.mode === "steady" ? 0.3 : 1;
          const strength =
            mix(Math.sqrt(10), 1 / Math.sqrt(maximum), rng.uniform()) ** -2;
          emit({
            t: bin * 60 + Math.floor(x * 60000) / 1000,
            kind: "collapse",
            strength: milli(strength),
          });
        }
      }
    }
    if (s.kettle > 0) {
      const rng = rngFor(6);
      if (rng.uniform() < 1 / 11.5) {
        const t = time(rng);
        if (!embers(t))
          emit({
            t,
            kind: "kettle",
            bout: [
              milli(mix(60, 150, rng.uniform())),
              milli(mix(40, 120, rng.uniform())),
              milli(mix(20, 60, rng.uniform())),
              milli(mix(60, 120, rng.uniform())),
            ],
          });
      }
    }
    if (s.purr > 0) {
      const rng = rngFor(7);
      if (rng.uniform() < 1 / 8.5)
        emit({
          t: time(rng),
          kind: "purr",
          dur: milli(mix(20, 120, rng.uniform())),
        });
    }
    if (s.housing === "sauna") {
      const rng = rngFor(8);
      if (rng.uniform() < 1 / 5.5) emit({ t: time(rng), kind: "steam" });
    }
  }
  function cycleLoad(k: number): number {
    let mass = 0;
    for (let j = k - 8; j <= k; j++)
      mass = Math.min(1, 0.15 * mass + (cycle(j).log ? logMass : 0.1));
    return mass;
  }
  let cachedK = NaN;
  let current = initial;
  let previousEnd = 0;
  let load = 0;
  let mass = logMass;
  const kindleEnd = 30 + 75 * (s.size + s.moisture);
  function sample(t: number): number {
    t = Math.max(0, t);
    if (s.mode === "steady") return initial.steady + drift(t);
    if (s.mode === "sleep") {
      const burn = sleepBurn(t);
      mass = (logMass * burn) / initial.peak;
      return burn;
    }
    const k = cycleIndex(t);
    const p = phase(t);
    if (k !== cachedK) {
      cachedK = k;
      current = cycle(k);
      previousEnd = 0.15 * cycleLoad(k - 1);
      load = cycleLoad(k);
    }
    mass =
      mix(previousEnd, load, smooth(Math.min(1, p / 0.12))) *
      (1 - 0.85 * p ** 1.2);
    let burn: number | undefined;
    let u = p;
    if (k === 0 && s.start === "kindle" && p < 0.7) {
      if (t <= kindleEnd) burn = mix(0.2, 0.6, smooth(t / kindleEnd));
      else {
        // Preserve the peak and steady plateau even when kindling spans the nominal roar.
        const peakTime = Math.max(
          period * 0.12,
          kindleEnd + Math.min(30, (0.7 * period - kindleEnd) / 3),
        );
        if (t < peakTime)
          burn = mix(
            0.6,
            current.peak,
            smooth((t - kindleEnd) / (peakTime - kindleEnd)),
          );
        else u = mix(0.12, 0.7, (t - peakTime) / (0.7 * period - peakTime));
      }
    }
    if (burn === undefined) {
      if (u < 0.12) burn = mix(depth * 0.9, current.peak, smooth(u / 0.12));
      else if (u < 0.28)
        burn = mix(
          current.peak,
          current.steady,
          Math.expm1((-3 * (u - 0.12)) / 0.16) / Math.expm1(-3),
        );
      else if (u < 0.7)
        burn =
          current.steady + (drift(t) * 4 * (u - 0.28) * (0.7 - u)) / 0.42 ** 2;
      else if (u < 0.9)
        burn = mix(current.steady, depth, smooth((u - 0.7) / 0.2));
      else burn = mix(depth, depth * 0.9, (u - 0.9) / 0.1);
    }
    if (stirs.size) {
      const bin = Math.floor(t / 60);
      for (let b = bin - 1; b <= bin; b++) {
        const stir = stirs.get(b);
        if (stir && t > stir.t && t < stir.t + stir.dur) {
          const x = (t - stir.t) / stir.dur;
          burn += stir.amp * 16 * (x * (1 - x)) ** 2;
        }
      }
    }
    return Math.min(1, burn);
  }

  const curves: Required<FireTimelineChunk["curves"]> = {
    burn: [],
    heat: [],
    mass: [],
    gust: [],
    draft: [],
  };
  const draftGain = -Math.expm1(-1 / 15);
  let prevGust = gust(first - 1);
  for (let block = anchor; block <= last; block += FIRE_CHUNK_SECONDS) {
    const warm = Math.max(0, block - 720);
    let heat = sample(warm);
    let draft = 0.3 + 0.7 * heat;
    for (
      let t = Math.min(warm, Math.max(first, block));
      t <= Math.min(last, block + FIRE_CHUNK_SECONDS - 1);
      t++
    ) {
      const burn = sample(t);
      heat += (burn - heat) * -Math.expm1(-1 / (20 + 50 * (s.size + mass)));
      draft += (0.3 + 0.7 * burn - draft) * draftGain;
      if (t < first || t < block) continue;
      const g = gust(t);
      if (prevGust < 0.8 && g >= 0.8 && t >= t0 && t < t1) {
        let peak = g;
        let dur = 1;
        for (; dur < 20; dur++) {
          const next = gust(t + dur);
          if (next < 0.8) break;
          peak = Math.max(peak, next);
        }
        emit({ t, kind: "flare", strength: milli(peak - 0.8), dur });
      }
      prevGust = g;
      curves.burn.push([t, level(burn)]);
      curves.heat.push([t, level(heat)]);
      curves.mass.push([t, level(mass)]);
      curves.gust.push([t, g]);
      curves.draft.push([t, level(draft)]);
    }
  }
  events.sort((a, b) => a.t - b.t || order[a.kind] - order[b.kind]);
  return {
    v: 1,
    kind: "fire",
    fv: FIRE_DIRECTOR_VERSION,
    sliceHash: fireSliceHash(s),
    seed: s.seed,
    t0,
    t1,
    curves,
    events,
  };
}
