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
  load(
    slice: DirectorSlice,
    fromSec: number,
  ): TimelineChunk | Promise<TimelineChunk>;
}

export const CHUNK_SECONDS = 300;
const LEAD_SECONDS = 60;

export class LocalTimeline implements TimelineSource {
  load(slice: DirectorSlice, fromSec: number) {
    return director(slice, fromSec, CHUNK_SECONDS);
  }
}

function sameSlice(a: DirectorSlice, b: DirectorSlice) {
  return (
    a.seed === b.seed &&
    a.evolution === b.evolution &&
    a.arcMin === b.arcMin &&
    a.loop === b.loop
  );
}

type Slot = { slice: DirectorSlice; chunk?: TimelineChunk };

export class TimelinePlayback {
  private slice: DirectorSlice;
  private pending: DirectorSlice;
  private now = 0;
  private chunks = new Map<number, Slot>();
  private edit?: ReturnType<typeof setTimeout>;
  private readonly local = new LocalTimeline();
  private warned = false;

  constructor(
    scene: Scene,
    private readonly source: TimelineSource,
    private readonly send: (chunk: TimelineChunk, restart: boolean) => void,
    private readonly dropAfter: (time: number) => void,
  ) {
    this.slice = this.pending = directorSlice(scene);
  }

  initialChunk() {
    return this.load(0, false, false);
  }

  update(scene: Scene) {
    const next = directorSlice(scene);
    if (sameSlice(next, this.pending)) return;

    this.pending = next;
    clearTimeout(this.edit);
    if (sameSlice(next, this.slice)) return;
    this.edit = setTimeout(() => {
      const restart = this.slice.seed !== next.seed;
      const cutoff = this.now + 20;
      this.dropAfter(cutoff);
      this.slice = next;
      if (restart) {
        this.chunks.clear();
        this.now = 0;
        this.load(0, true);
        return;
      }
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
    const from = Math.floor(this.now / CHUNK_SECONDS) * CHUNK_SECONDS;
    for (const start of this.chunks.keys())
      if (start < from) this.chunks.delete(start);
    this.load(from);
    const current = this.chunks.get(from);
    if (current && !current.chunk) this.finishLocal(from, current);
    const next = from + CHUNK_SECONDS;
    if (this.now >= next - LEAD_SECONDS) this.load(next);
    const upcoming = this.chunks.get(next);
    if (upcoming && !upcoming.chunk && this.now >= next - 2)
      this.finishLocal(next, upcoming);
  }

  private finishLocal(from: number, slot: Slot) {
    slot.chunk = this.local.load(slot.slice, from);
    this.send(slot.chunk, false);
  }

  private load(from: number, restart = false, notify = true) {
    if (this.chunks.has(from)) return this.chunks.get(from)?.chunk;
    const slice = this.slice;
    const slot: Slot = { slice };
    this.chunks.set(from, slot);
    const finish = (chunk: TimelineChunk) => {
      if (slot.chunk || this.chunks.get(from) !== slot) return slot.chunk;
      if (chunk.dv !== DIRECTOR_VERSION || chunk.seed !== slice.seed) {
        if (!this.warned) {
          this.warned = true;
          console.warn(
            "Timeline version or seed differs. Using the local director.",
          );
        }
        chunk = this.local.load(slice, from);
      }
      slot.chunk = chunk;
      if (notify) this.send(chunk, restart);
      return chunk;
    };
    const result = this.source.load(slice, from);
    return result instanceof Promise
      ? result.then(finish, () => finish(this.local.load(slice, from)))
      : finish(result);
  }
}
