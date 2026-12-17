// Director windows for stream playback.
import {
  DIRECTOR_VERSION,
  type DirectorSlice,
  director,
  directorSlice,
  type LightningCandidate,
  type Scene,
  type TimelineChunk,
} from "@hold-please/scene";

interface EventSink {
  pushTimeline(chunk: TimelineChunk): void;
  offerStrike(candidate: LightningCandidate): unknown;
}

export interface EventSource {
  feed(t0: number, t1: number, sink: EventSink): void;
}

export class NoEvents implements EventSource {
  feed(): void {}
}

const CHUNK_SECONDS = 300;

export class DirectorEventSource implements EventSource {
  private readonly slice: DirectorSlice;
  private nextStart: number;

  constructor(scene: Scene, startSec: number) {
    this.slice = directorSlice(scene);
    this.nextStart = Math.floor(startSec / CHUNK_SECONDS) * CHUNK_SECONDS;
  }

  feed(t0: number, t1: number, sink: EventSink): void {
    this.nextStart = Math.max(
      this.nextStart,
      Math.floor(t0 / CHUNK_SECONDS) * CHUNK_SECONDS,
    );
    while (this.nextStart < t1 + CHUNK_SECONDS) {
      const chunk = director(this.slice, this.nextStart, CHUNK_SECONDS);
      if (chunk.dv === DIRECTOR_VERSION) sink.pushTimeline(chunk);
      this.nextStart = chunk.t1;
    }
  }
}
