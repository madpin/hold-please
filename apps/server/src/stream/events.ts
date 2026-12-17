// Director windows for the stream. J6b supplies engine playback of curves, gusts and timeline-driven parameters.
import {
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
  private current?: TimelineChunk;
  private next?: TimelineChunk;
  private index = 0;

  constructor(
    scene: Scene,
    private readonly startSec: number,
  ) {
    this.slice = directorSlice(scene);
  }

  feed(t0: number, t1: number, sink: EventSink): void {
    let from = Math.floor(t0 / CHUNK_SECONDS) * CHUNK_SECONDS;
    while (from < t1) {
      if (this.current?.t0 !== from) {
        if (this.next?.t0 === from) {
          this.current = this.next;
        } else {
          this.current = director(this.slice, from, CHUNK_SECONDS);
          sink.pushTimeline(this.current);
        }
        this.next = director(this.slice, this.current.t1, CHUNK_SECONDS);
        sink.pushTimeline(this.next);
        this.index = 0;
      }
      const current = this.current;
      while (this.index < current.events.length) {
        const event = current.events[this.index];
        if (event.t >= t1) break;
        this.index++;
        if (event.type === "lightning" && event.t >= t0) {
          // The engine frame counter starts at zero even when scene playback starts at an offset.
          sink.offerStrike({ ...event, t: event.t - this.startSec });
        }
      }
      from = current.t1;
    }
  }
}
