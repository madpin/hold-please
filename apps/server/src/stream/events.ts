// Lookahead for complete director chunks on the stream's scene clock.
import {
  type AnyScene,
  DIRECTOR_VERSION,
  type DirectorSlice,
  director,
  directorSlice,
  directorSliceHash,
  FIRE_CHUNK_SECONDS,
  type FireLayer,
  type FireTimelineChunk,
  fireDirector,
  fireSlice,
  type Scene,
  splitMix,
  type TimelineChunk,
} from "@hold-please/scene";
import { TimelineCache } from "../director-timeline";
import { audibleFire } from "./mix";

interface EventSink {
  pushTimeline(chunk: TimelineChunk): void;
  pushFireTimeline?(chunk: FireTimelineChunk): void;
}

export interface EventSource {
  feed(t0: number, t1: number, sink: EventSink): void;
}

export class NoEvents implements EventSource {
  feed(): void {}
}

const CHUNK_SECONDS = 300; // equals FIRE_CHUNK_SECONDS
const LEAD_SECONDS = 60;
const windowStart = (time: number) =>
  Math.floor(time / CHUNK_SECONDS) * CHUNK_SECONDS;
const defaultCache = new TimelineCache();

export class DirectorEventSource implements EventSource {
  private readonly slice: DirectorSlice;
  private readonly sliceHash: string;
  private nextStart: number;
  private warned = false;

  constructor(
    scene: Scene,
    startSec: number,
    private readonly cache: Pick<TimelineCache, "get"> = defaultCache,
  ) {
    this.slice = directorSlice(scene);
    this.sliceHash = directorSliceHash(this.slice);
    this.nextStart = windowStart(startSec);
  }

  feed(t0: number, t1: number, sink: EventSink): void {
    if (this.nextStart > t1 + LEAD_SECONDS) return;
    this.nextStart = Math.max(this.nextStart, windowStart(t0));
    while (this.nextStart <= t1 + LEAD_SECONDS) {
      const start = this.nextStart;
      sink.pushTimeline(this.load(start));
      this.nextStart = start + CHUNK_SECONDS;
    }
  }

  private load(start: number) {
    try {
      const { chunk } = this.cache.get(
        this.slice,
        DIRECTOR_VERSION,
        start,
        CHUNK_SECONDS,
      );
      if (
        chunk.dv === DIRECTOR_VERSION &&
        chunk.seed === this.slice.seed &&
        chunk.sliceHash === this.sliceHash &&
        chunk.t0 === start &&
        chunk.t1 === start + CHUNK_SECONDS
      )
        return chunk;
    } catch {
      // A cache failure leaves direct generation available.
    }
    if (!this.warned) {
      this.warned = true;
      console.warn(
        "Stream timeline cache failed. Generating director chunks directly.",
      );
    }
    return director(this.slice, start, CHUNK_SECONDS);
  }
}

// Fire chunks come straight from the director: no remote route, no cache.
export class FireEventSource implements EventSource {
  private readonly slice: ReturnType<typeof fireSlice>;
  private nextStart: number;

  constructor(fire: FireLayer, seed: number, startSec: number) {
    this.slice = fireSlice(seed, fire.params);
    this.nextStart = windowStart(startSec);
  }

  feed(t0: number, t1: number, sink: EventSink): void {
    if (this.nextStart > t1 + LEAD_SECONDS) return;
    this.nextStart = Math.max(this.nextStart, windowStart(t0));
    while (this.nextStart <= t1 + LEAD_SECONDS) {
      const start = this.nextStart;
      sink.pushFireTimeline?.(
        fireDirector(this.slice, start, FIRE_CHUNK_SECONDS),
      );
      this.nextStart = start + FIRE_CHUNK_SECONDS;
    }
  }
}

class CombinedEvents implements EventSource {
  constructor(private readonly sources: EventSource[]) {}
  feed(t0: number, t1: number, sink: EventSink): void {
    for (const source of this.sources) source.feed(t0, t1, sink);
  }
}

// Rain chunks always flow (shared.director also drives the wind gust curve);
// fire chunks only when an audible fire layer exists.
export function sceneEvents(
  scene: AnyScene,
  startSec: number,
  cache?: Pick<TimelineCache, "get">,
): EventSource {
  if (scene.v === 1) return new DirectorEventSource(scene, startSec, cache);
  const { base } = splitMix(scene);
  const rain = new DirectorEventSource(base, startSec, cache);
  const fire = audibleFire(scene);
  return fire
    ? new CombinedEvents([
        rain,
        new FireEventSource(fire, scene.seed, startSec),
      ])
    : rain;
}
