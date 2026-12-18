// Client-side fire director: local chunks prefetched one ahead, start positions, and a curve sampler.
import {
  type AnyScene,
  FIRE_CHUNK_SECONDS,
  type FireCurve,
  type FireDirectorEvent,
  type FireDirectorSlice,
  type FireParams,
  type FireTimelineChunk,
  fireDirector,
  fireSlice,
  fireSliceHash,
} from "@hold-please/scene";
import { fireParamsOf } from "./mixLayers";

// Same lead and edit debounce as the rain timeline.
export const FIRE_LEAD_SECONDS = 60;
const EDIT_DEBOUNCE_MS = 400;

const chunkStart = (sec: number) =>
  Math.floor(Math.max(0, sec) / FIRE_CHUNK_SECONDS) * FIRE_CHUNK_SECONDS;

export class FirePlayback {
  private slice: FireDirectorSlice;
  private hash: string;
  private pending: string;
  private now: number;
  private loaded = new Set<number>();
  private edit?: ReturnType<typeof setTimeout>;

  constructor(
    readonly seed: number,
    params: FireParams,
    private readonly send: (chunk: FireTimelineChunk) => void,
    startSec = 0,
  ) {
    this.slice = fireSlice(seed, params);
    this.hash = this.pending = fireSliceHash(this.slice);
    this.now = Math.max(0, startSec);
  }

  // The chunk covering the start position, returned for the processor options or a restart, not sent.
  initialChunk(): FireTimelineChunk {
    const from = chunkStart(this.now);
    this.loaded.add(from);
    return fireDirector(this.slice, from, FIRE_CHUNK_SECONDS);
  }

  advance(now: number) {
    this.now = Math.max(0, now);
    this.fill();
  }

  // Only lifecycle (slice) edits produce new chunks; a pushed chunk replaces the old one from the worklet's now.
  update(params: FireParams) {
    const slice = fireSlice(this.seed, params);
    const hash = fireSliceHash(slice);
    if (hash === this.pending) return;
    this.pending = hash;
    clearTimeout(this.edit);
    if (hash === this.hash) return;
    this.edit = setTimeout(() => {
      this.slice = slice;
      this.hash = hash;
      const reload = [...this.loaded].sort((a, b) => a - b);
      this.loaded.clear();
      for (const from of reload) this.load(from);
      this.fill();
    }, EDIT_DEBOUNCE_MS);
  }

  dispose() {
    clearTimeout(this.edit);
  }

  private fill() {
    const from = chunkStart(this.now);
    for (const start of this.loaded)
      if (start < from) this.loaded.delete(start);
    this.load(from);
    const next = from + FIRE_CHUNK_SECONDS;
    if (this.now >= next - FIRE_LEAD_SECONDS) this.load(next);
  }

  private load(from: number) {
    if (this.loaded.has(from)) return;
    this.loaded.add(from);
    this.send(fireDirector(this.slice, from, FIRE_CHUNK_SECONDS));
  }
}

export type FireCurveName = keyof FireTimelineChunk["curves"];

function at(points: FireCurve, t: number) {
  let lo = 0;
  let hi = points.length - 1;
  if (t <= points[0][0]) return points[0][1];
  if (t >= points[hi][0]) return points[hi][1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (points[mid][0] <= t) lo = mid;
    else hi = mid;
  }
  const [ta, va] = points[lo];
  const [tb, vb] = points[hi];
  return va + ((vb - va) * (t - ta)) / (tb - ta);
}

/**
 * Samples a director curve (default `burn`) over `hours` from scene second `fromSec`, one
 * `[t, value]` point every `stepSec`, from the same 300 s chunks the audio plays. Chunks without
 * the curve contribute no points. Cost is about one director chunk per 300 s of range.
 */
export function sampleFireCurve(
  seed: number,
  params: FireParams,
  hours: number,
  stepSec = 60,
  curve: FireCurveName = "burn",
  fromSec = 0,
): FireCurve {
  if (!(hours > 0) || !(stepSec > 0) || !Number.isFinite(fromSec)) return [];
  const slice = fireSlice(seed, params);
  const end = fromSec + hours * 3600;
  const out: FireCurve = [];
  let chunk: FireTimelineChunk | undefined;
  for (let i = 0; ; i++) {
    const t = fromSec + i * stepSec;
    if (t > end) break;
    const from = chunkStart(t);
    if (!chunk || chunk.t0 !== from)
      chunk = fireDirector(slice, from, FIRE_CHUNK_SECONDS);
    const points = chunk.curves[curve];
    if (points?.length) out.push([t, at(points, t)]);
  }
  return out;
}

export type BurnSample = {
  t: number;
  burn: number;
  // Director events in [t, t + stepSeconds).
  events: FireDirectorEvent[];
};

/**
 * The lifecycle scrubber's data: the director's burn level every `stepSeconds` for `hours`, with the
 * events (logs added, collapses, ...) that fall in each step. `source` is a mix (empty without a fire
 * layer) or a seed with fire params. Cost is about one director chunk per 300 s of range.
 */
export function sampleBurnCurve(
  source: AnyScene | { seed: number; params: FireParams },
  hours: number,
  stepSeconds = 60,
  fromSec = 0,
): BurnSample[] {
  const params = "params" in source ? source.params : fireParamsOf(source);
  if (
    !params ||
    !(hours > 0) ||
    !(stepSeconds > 0) ||
    !Number.isFinite(fromSec)
  )
    return [];
  const slice = fireSlice(source.seed, params);
  const end = fromSec + hours * 3600;
  const out: BurnSample[] = [];
  const chunks = new Map<number, FireTimelineChunk>();
  const chunkAt = (from: number) => {
    let chunk = chunks.get(from);
    if (!chunk) {
      chunk = fireDirector(slice, from, FIRE_CHUNK_SECONDS);
      chunks.clear();
      chunks.set(from, chunk);
    }
    return chunk;
  };
  const eventsIn = (a: number, b: number) => {
    const found: FireDirectorEvent[] = [];
    for (let from = chunkStart(a); from < b; from += FIRE_CHUNK_SECONDS)
      for (const e of chunkAt(from).events)
        if (e.t >= a && e.t < b) found.push(e);
    return found;
  };
  for (let i = 0; ; i++) {
    const t = fromSec + i * stepSeconds;
    if (t > end) break;
    const points = chunkAt(chunkStart(t)).curves.burn;
    if (!points?.length) continue;
    out.push({
      t,
      burn: at(points, t),
      events: eventsIn(t, t + stepSeconds),
    });
  }
  return out;
}
