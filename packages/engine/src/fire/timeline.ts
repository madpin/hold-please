// Scene-clock fire curves and director events. Replacement chunks own their overlap.
import type {
  FireCurve,
  FireDirectorEvent,
  FireTimelineChunk,
} from "../../../scene/src";
import { DIRECTOR_KINDS, type FireDrive } from "./drive";
import { BLOCK, BURN_REFERENCE } from "./trims";

const neutral = {
  burn: BURN_REFERENCE,
  heat: BURN_REFERENCE,
  mass: 1,
  gust: 0.5,
  draft: 0.5,
};
const names = Object.keys(neutral) as (keyof typeof neutral)[];
type Segment = { from: number; to: number; chunk: FireTimelineChunk };
function sample(points: FireCurve | undefined, t: number, otherwise: number) {
  if (!points?.length) return otherwise;
  let lo = 0,
    hi = points.length - 1;
  if (t <= points[0][0]) return points[0][1];
  if (t >= points[hi][0]) return points[hi][1];
  while (hi - lo > 1) {
    const m = (lo + hi) >>> 1;
    if (points[m][0] <= t) lo = m;
    else hi = m;
  }
  const a = points[lo],
    b = points[hi];
  return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
}
function append(out: FireDrive["events"], e: FireDirectorEvent, at: number) {
  if (out.count === out.at.length) return;
  const i = out.count++;
  out.kind[i] = DIRECTOR_KINDS.indexOf(e.kind);
  out.at[i] = at;
  out.a[i] = out.b[i] = out.c[i] = out.cool[i] = 0;
  switch (e.kind) {
    case "logAdded":
      out.a[i] = e.size;
      break;
    case "collapse":
      out.a[i] = e.strength;
      break;
    case "flare":
      out.a[i] = e.strength;
      out.b[i] = e.dur;
      break;
    case "purr":
      out.a[i] = e.dur;
      break;
    case "kettle":
      out.a[i] = e.bout[0];
      out.b[i] = e.bout[1];
      out.c[i] = e.bout[2];
      out.cool[i] = e.bout[3];
      break;
  }
}
export class FireTimeline {
  private segments: Segment[] = [];
  private events: FireDirectorEvent[] = [];
  private next = 0;
  constructor(private readonly seed: number) {}
  push(chunk: FireTimelineChunk, now: number) {
    const start = Math.max(now, chunk.t0);
    if (chunk.seed !== this.seed || chunk.fv !== 1 || chunk.t1 <= start) return;
    const next: Segment[] = [];
    for (const s of this.segments) {
      if (s.to <= now) continue;
      if (s.from < start) next.push({ ...s, to: Math.min(start, s.to) });
      if (s.to > chunk.t1)
        next.push({ ...s, from: Math.max(chunk.t1, s.from) });
    }
    next.push({ from: start, to: chunk.t1, chunk });
    this.segments = next.sort((a, b) => a.from - b.from);
    this.events = this.events
      .slice(this.next)
      .filter((e) => e.t >= now && (e.t < start || e.t >= chunk.t1))
      .concat(chunk.events.filter((e) => e.t >= start && e.t < chunk.t1))
      .sort((a, b) => a.t - b.t);
    this.next = 0;
  }
  dropAfter(time: number) {
    this.segments = this.segments.filter((s) => s.from < time);
    for (const s of this.segments) s.to = Math.min(time, s.to);
    this.events = this.events.slice(this.next).filter((e) => e.t < time);
    this.next = 0;
  }
  apply(drive: FireDrive) {
    const t = drive.timeSec;
    let curves: FireTimelineChunk["curves"] | undefined;
    for (let i = 0; i < this.segments.length; i++) {
      const s = this.segments[i];
      if (s.from > t) break;
      if (t < s.to) {
        curves = s.chunk.curves;
        break;
      }
    }
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      drive.curve[name] = sample(curves?.[name], t, neutral[name]);
    }
    const out = drive.events;
    out.count = 0;
    while (this.next < this.events.length) {
      const e = this.events[this.next];
      // Millisecond director timestamps can fall a few ulps below an integer frame.
      const at = Math.floor((e.t - t) * drive.rate + 1e-7);
      if (at >= BLOCK) break;
      if (at >= 0) append(out, e, at);
      this.next++;
    }
  }
}
