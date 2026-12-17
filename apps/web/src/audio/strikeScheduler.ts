// Timeline chunks retained across audio quality changes.
import { DIRECTOR_VERSION, type TimelineChunk } from "@hold-please/scene";

export class StrikeScheduler {
  private chunks = new Map<number, TimelineChunk>();

  constructor(private readonly seed: number) {}

  push(
    chunk: TimelineChunk,
    engine: { pushTimeline(chunk: TimelineChunk): void },
    now: number,
  ) {
    for (const [start, previous] of this.chunks)
      if (previous.t1 < now) this.chunks.delete(start);
    if (chunk.dv === DIRECTOR_VERSION && chunk.seed === this.seed) {
      engine.pushTimeline(chunk);
      this.chunks.delete(chunk.t0);
      this.chunks.set(chunk.t0, chunk);
    }
  }

  dropAfter(time: number) {
    for (const start of this.chunks.keys())
      if (start > time) this.chunks.delete(start);
  }

  restore(engine: { pushTimeline(chunk: TimelineChunk): void }) {
    for (const chunk of this.chunks.values()) engine.pushTimeline(chunk);
  }
}
