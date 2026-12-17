// Candidate scheduling on the scene clock.
import {
  DIRECTOR_VERSION,
  type LightningCandidate,
  type TimelineChunk,
} from "@hold-please/scene";

export class StrikeScheduler {
  private chunks = new Map<number, TimelineChunk>();
  private offered = new Map<number, Set<number>>();

  constructor(private readonly seed: number) {}

  push(chunk: TimelineChunk) {
    if (chunk.dv === DIRECTOR_VERSION && chunk.seed === this.seed)
      this.chunks.set(chunk.t0, chunk);
  }

  dropAfter(time: number) {
    for (const start of this.chunks.keys())
      if (start > time) this.chunks.delete(start);
  }

  // A replaced engine never received the strikes offered ahead of the clock.
  releaseOffers() {
    this.offered.clear();
  }

  advance(
    now: number,
    until: number,
    offer: (candidate: LightningCandidate) => void,
  ) {
    for (const t of this.offered.keys()) if (t < now) this.offered.delete(t);

    // Normal chunks are disjoint, but can arrive out of order.
    for (const [start, chunk] of this.chunks) {
      if (chunk.t1 <= now) this.chunks.delete(start);
    }
    const chunks = [...this.chunks.values()].sort((a, b) => a.t0 - b.t0);
    for (const chunk of chunks) {
      if (chunk.t0 >= until) break;
      for (const candidate of chunk.events) {
        if (candidate.t >= until) break;
        if (candidate.type !== "lightning" || candidate.t < now) continue;
        const seeds = this.offered.get(candidate.t) ?? new Set<number>();
        if (seeds.has(candidate.seed)) continue;
        seeds.add(candidate.seed);
        this.offered.set(candidate.t, seeds);
        offer(candidate);
      }
    }
  }
}
