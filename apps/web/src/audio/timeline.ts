// Local director chunks and playback-driven prefetch.
import {
  DIRECTOR_VERSION,
  type DirectorSlice,
  director,
  directorSlice,
  type Scene,
  type TimelineChunk,
} from "@hold-please/scene";

export interface TimelineSource {
  load(slice: DirectorSlice, fromSec: number): TimelineChunk;
}

const chunkSec = 300;

export class LocalTimeline implements TimelineSource {
  load(slice: DirectorSlice, fromSec: number) {
    return director(slice, fromSec, chunkSec);
  }
}

export class TimelinePlayback {
  private slice: DirectorSlice;
  private pending: DirectorSlice;
  private now = 0;
  private chunks = new Map<number, TimelineChunk>();
  private edit?: ReturnType<typeof setTimeout>;

  constructor(
    scene: Scene,
    private readonly source: TimelineSource,
    private readonly send: (chunk: TimelineChunk, restart: boolean) => void,
    private readonly dropAfter: (time: number) => void,
  ) {
    this.slice = this.pending = directorSlice(scene);
  }

  initialChunk() {
    const chunk = this.source.load(this.slice, 0);
    if (chunk.dv !== DIRECTOR_VERSION) return;
    this.chunks.set(0, chunk);
    return chunk;
  }

  update(scene: Scene) {
    const next = directorSlice(scene);
    const { seed, evolution, arcMin, loop } = this.pending;
    if (
      next.seed === seed &&
      next.evolution === evolution &&
      next.arcMin === arcMin &&
      next.loop === loop
    )
      return;

    this.pending = next;
    clearTimeout(this.edit);
    this.edit = setTimeout(() => {
      const restart = this.slice.seed !== next.seed;
      if (restart) {
        this.chunks.clear();
        this.now = 0;
      }
      this.slice = next;
      if (restart) {
        this.load(0, true);
        return;
      }
      const cutoff = this.now + 20;
      this.dropAfter(cutoff);
      const replace = [...this.chunks.keys()].filter((from) => from > cutoff);
      for (const from of replace) this.chunks.delete(from);
      this.fill();
      for (const from of replace) this.load(from);
    }, 400);
  }

  advance(now: number, seed: number) {
    if (seed !== this.slice.seed) return;
    this.now = now;
    this.fill();
  }

  private fill() {
    const from = Math.floor(this.now / chunkSec) * chunkSec;
    for (const start of this.chunks.keys())
      if (start < from) this.chunks.delete(start);
    this.load(from);
    if (this.now >= from + chunkSec - 60) this.load(from + chunkSec);
  }

  private load(from: number, restart = false) {
    if (this.chunks.has(from)) return;
    const chunk = this.source.load(this.slice, from);
    if (chunk.dv !== DIRECTOR_VERSION) return;
    this.chunks.set(from, chunk);
    this.send(chunk, restart);
  }
}
