// Scene-clock automation segments and the pending director candidate queue.
import type { DIRECTOR_VERSION, TimelineChunk } from "../../scene/src/index";

const version: typeof DIRECTOR_VERSION = 2;
type Curves = TimelineChunk["curves"];
type Name = keyof Curves;
const neutral = {
  intensity: 1,
  wobble: 0,
  distance: 0,
  gust: 0.5,
  tdist: 1,
  cloud: 0,
};
type Segment = {
  from: number;
  to: number;
  chunk: TimelineChunk;
  fadeStart: number;
  previous?: Segment;
};

function fadeFrom(segment: Segment, start: number): Segment {
  // A later transition only needs history that can still contribute at its start.
  if (!segment.previous) return segment;
  if (start >= segment.fadeStart + 2)
    return { ...segment, previous: undefined };
  return { ...segment, previous: fadeFrom(segment.previous, start) };
}

function sample(points: Curves[Name], t: number, fallback: number) {
  if (!points?.length) return fallback;
  let lo = 0,
    hi = points.length - 1;
  if (t <= points[lo][0]) return points[lo][1];
  if (t >= points[hi][0]) return points[hi][1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (points[mid][0] <= t) lo = mid;
    else hi = mid;
  }
  const left = points[lo],
    right = points[hi];
  return (
    left[1] + (right[1] - left[1]) * ((t - left[0]) / (right[0] - left[0]))
  );
}

function value(segment: Segment, name: Name, t: number): number {
  const v = sample(
    segment.chunk.curves[name],
    Math.min(segment.chunk.t1, t),
    neutral[name],
  );
  const mix = (t - segment.fadeStart) / 2;
  if (!segment.previous || mix >= 1) return v;
  const old = value(segment.previous, name, t);
  return old + (v - old) * Math.max(0, mix);
}

export class Timeline {
  private segments: Segment[] = [];
  private events: TimelineChunk["events"] = [];
  private index = 0;
  constructor(private readonly seed: number) {}

  at(t: number) {
    for (let i = 0; i < this.segments.length; i++) {
      const segment = this.segments[i];
      if (segment.from <= t && t < segment.to) return segment;
    }
  }

  curve(name: Name, t: number, segment = this.at(t)) {
    return segment ? value(segment, name, t) : neutral[name];
  }

  push(chunk: TimelineChunk, now: number) {
    const start = Math.max(chunk.t0, now);
    if (chunk.dv !== version || chunk.seed !== this.seed || chunk.t1 <= start)
      return;
    const updated: Segment[] = [];
    const previous =
      this.at(start) ?? this.segments.find((s) => s.to === start);
    const incoming: Segment = {
      from: start,
      to: chunk.t1,
      chunk,
      fadeStart: start,
    };
    if (previous && previous.chunk.sliceHash !== chunk.sliceHash)
      incoming.previous = fadeFrom(previous, start);
    else if (previous?.previous && start < previous.fadeStart + 2) {
      incoming.fadeStart = previous.fadeStart;
      incoming.previous = previous.previous;
    }
    for (const s of this.segments) {
      if (s.to <= now) continue;
      if (s.from < start) updated.push({ ...s, to: Math.min(start, s.to) });
      if (s.to > chunk.t1) {
        const after = { ...s, from: Math.max(s.from, chunk.t1) };
        if (
          after.from === chunk.t1 &&
          after.chunk.sliceHash !== chunk.sliceHash
        ) {
          after.fadeStart = after.from;
          after.previous = fadeFrom(incoming, after.from);
        }
        updated.push(after);
      }
    }
    updated.push(incoming);
    this.segments = updated.sort((a, b) => a.from - b.from);
    this.events = this.events
      .slice(this.index)
      .filter((e) => e.t < start || e.t >= chunk.t1)
      .concat(chunk.events.filter((e) => start <= e.t && e.t < chunk.t1))
      .sort((a, b) => a.t - b.t);
    this.index = 0;
  }

  dropAfter(t: number) {
    this.segments = this.segments.filter((s) => s.chunk.t0 <= t);
    this.events = this.events.slice(this.index).filter((e) => this.at(e.t));
    this.index = 0;
  }

  peek() {
    return this.events[this.index];
  }
  advance() {
    this.index++;
  }
}
