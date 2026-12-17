// HTTP timeline source with bounded retries and local fallback.
import {
  DIRECTOR_VERSION,
  type DirectorSlice,
  directorSliceHash,
  type TimelineChunk,
} from "@hold-please/scene";
import { CHUNK_SECONDS, LocalTimeline, type TimelineSource } from "./timeline";

const TIMEOUT_MS = 2000;
const RETRY_DELAY_MS = 200;

export class RemoteTimeline implements TimelineSource {
  private readonly local = new LocalTimeline();
  private readonly pending = new Map<string, Promise<TimelineChunk>>();
  private warned = false;

  constructor(
    private readonly request: (
      path: string,
      init: RequestInit,
    ) => Promise<Response> = (path, init) => fetch(path, init),
    private readonly online = () => globalThis.navigator?.onLine !== false,
  ) {}

  load(slice: DirectorSlice, fromSec: number) {
    const hash = directorSliceHash(slice);
    const key = `${hash}:${fromSec}`;
    const existing = this.pending.get(key);
    if (existing) return existing;
    const pending = this.fetchChunk(slice, hash, fromSec).finally(() => {
      this.pending.delete(key);
    });
    this.pending.set(key, pending);
    return pending;
  }

  private async fetchChunk(
    slice: DirectorSlice,
    hash: string,
    fromSec: number,
  ) {
    if (!this.online()) return this.local.load(slice, fromSec);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => {
        resolve(undefined);
        controller.abort();
      }, TIMEOUT_MS);
    });
    const body = JSON.stringify({
      dv: DIRECTOR_VERSION,
      slice,
      fromSec,
      durSec: CHUNK_SECONDS,
    });
    const attempt = async () => {
      for (let n = 0; n < 2; n++) {
        if (controller.signal.aborted || !this.online()) return;
        try {
          const response = await this.request("/api/director/timeline", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-HP": "1" },
            body,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          if (!response.ok) {
            void response.body?.cancel().catch(() => {});
            if (response.status === 409) this.warnMismatch();
            if (response.status < 500) return;
            throw new Error("Timeline request failed");
          }
          const chunk = (await response.json()) as TimelineChunk | null;
          if (controller.signal.aborted || !chunk) return;
          if (chunk.dv !== DIRECTOR_VERSION || chunk.seed !== slice.seed) {
            this.warnMismatch();
            return;
          }
          if (
            chunk.v === 1 &&
            chunk.sliceHash === hash &&
            chunk.t0 === Math.round(fromSec * 1000) / 1000 &&
            chunk.t1 === Math.round((fromSec + CHUNK_SECONDS) * 1000) / 1000 &&
            chunk.curves &&
            Array.isArray(chunk.events)
          )
            return chunk;
          return;
        } catch {
          if (n === 1 || controller.signal.aborted) return;
          await new Promise<void>((resolve) => {
            retry = setTimeout(resolve, RETRY_DELAY_MS);
            controller.signal.addEventListener("abort", () => resolve(), {
              once: true,
            });
          });
        }
      }
    };
    try {
      return (
        (await Promise.race([attempt(), timeout])) ??
        this.local.load(slice, fromSec)
      );
    } finally {
      clearTimeout(timer);
      clearTimeout(retry);
    }
  }

  private warnMismatch() {
    if (this.warned) return;
    this.warned = true;
    console.warn(
      "Remote timeline version or seed differs. Using the local director.",
    );
  }
}
