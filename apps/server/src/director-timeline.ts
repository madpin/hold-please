// Timeline request validation and the shared director chunk cache.
import { createHash } from "node:crypto";
import {
  type DirectorSlice,
  director,
  directorSliceHash,
  PARAMS,
  type TimelineChunk,
} from "@hold-please/scene";
import { z } from "zod";

export const DEFAULT_TIMELINE_ENTRIES = 256;
export const DEFAULT_TIMELINE_BYTES = 5 * 1024 * 1024;
const MAX_CHUNK_SECONDS = 600;

export const timelineRequest = z.strictObject({
  dv: z.number().int().nonnegative(),
  slice: z.strictObject({
    seed: z.number().int().min(PARAMS.seed.min).max(PARAMS.seed.max),
    evolution: z.enum(PARAMS.director.evolution.values),
    arcMin: z
      .number()
      .min(PARAMS.director.arcMin.min)
      .max(PARAMS.director.arcMin.max),
    loop: z.boolean(),
  }),
  fromSec: z
    .number()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER / 1000 - 2 * MAX_CHUNK_SECONDS),
  durSec: z.number().min(0.001).max(MAX_CHUNK_SECONDS),
});

type Entry = {
  chunk: TimelineChunk;
  json: string;
  etag: string;
  bytes: number;
};

export class TimelineCache {
  private entries = new Map<string, Entry>();
  private bytes = 0;

  constructor(
    private readonly maxEntries = DEFAULT_TIMELINE_ENTRIES,
    private readonly maxBytes = DEFAULT_TIMELINE_BYTES,
  ) {}

  get(
    slice: DirectorSlice,
    dv: number,
    fromSec: number,
    durSec: number,
  ): Entry {
    const t0 = Math.round(fromSec * 1000);
    const t1 = Math.round((fromSec + durSec) * 1000);
    const key = `${directorSliceHash(slice)}:${slice.seed}:${dv}:${t0}:${t1}`;
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing;
    }

    const chunk = director(slice, fromSec, durSec);
    if (chunk.dv !== dv) throw new RangeError("Unsupported director version");
    const json = JSON.stringify(chunk);
    const etag = `"${createHash("sha256").update(json).digest("hex")}"`;
    const bytes = Buffer.byteLength(json);
    const entry = { chunk, json, etag, bytes };
    if (this.maxEntries === 0 || bytes > this.maxBytes) return entry;
    this.entries.set(key, entry);
    this.bytes += bytes;
    for (const [oldest, value] of this.entries) {
      if (this.entries.size <= this.maxEntries && this.bytes <= this.maxBytes)
        break;
      this.entries.delete(oldest);
      this.bytes -= value.bytes;
    }
    return entry;
  }
}
