// Saved-scene requests and live media playback.
import type { Scene } from "@hold-please/scene";

type Format = "mp3" | "opus";
type StreamAudio = Pick<
  HTMLAudioElement,
  | "addEventListener"
  | "removeEventListener"
  | "removeAttribute"
  | "src"
  | "play"
  | "pause"
  | "load"
  | "muted"
  | "volume"
  | "currentTime"
  | "canPlayType"
> & { remote?: Pick<RemotePlayback, "state" | "addEventListener"> };

export async function saveScene(scene: Scene, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch("/api/scenes", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-HP": "1" },
      body: JSON.stringify({ scene }),
      signal,
    });
  } catch {
    throw new Error("Could not reach the server. Try again.");
  }
  if (response.status === 429)
    throw new Error("Too many saves. Try again later.");
  if (response.status === 413)
    throw new Error("This scene is too large to save.");
  if (!response.ok) throw new Error("Could not save this scene. Try again.");
  const { id } = (await response.json()) as { id: string };
  return { id, seed: scene.seed };
}

export function isIOS({
  userAgent,
  maxTouchPoints,
}: Pick<Navigator, "userAgent" | "maxTouchPoints">) {
  return (
    /iPad|iPhone|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
  );
}

export function streamFormat(
  audio: Pick<StreamAudio, "canPlayType" | "remote">,
  nav: Pick<Navigator, "userAgent" | "maxTouchPoints">,
): Format {
  if (isIOS(nav) || (audio.remote && audio.remote.state !== "disconnected"))
    return "mp3";
  return audio.canPlayType("audio/ogg; codecs=opus") ? "opus" : "mp3";
}

export function streamUrl(
  saved: { id: string; seed: number },
  format: Format,
  t: number,
  seed: number,
  remaining: number,
) {
  const offset = Number.isFinite(t)
    ? Math.min(Math.max(0, t), Number.MAX_SAFE_INTEGER / 48000 - 601)
    : 0;
  const query = new URLSearchParams({ f: format, t: offset.toFixed(1) });
  if (seed !== saved.seed) query.set("seed", String(seed));
  if (Number.isFinite(remaining))
    query.set("sleepMin", String(Math.max(5, Math.min(480, remaining / 60))));
  return `/stream/${encodeURIComponent(saved.id)}?${query}`;
}

export const STREAM_TIMEOUT = 8000;
const unavailable = "Background audio could not start. Tap to retry.";
export const capacityNotice = "The server is full right now.";
export const CAPACITY_RETRY_SEC = 30;

// Seconds from a Retry-After header (delta or HTTP date); 30 when absent or unusable.
export function capacityRetrySec(header: string | null, now = Date.now()) {
  const value = header?.trim() ?? "";
  const sec = /^\d+$/.test(value)
    ? Number(value)
    : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isFinite(sec) && sec >= 0
    ? Math.min(sec, 600)
    : CAPACITY_RETRY_SEC;
}

type Callbacks = {
  playing: (position: number, startupMs: number, format: Format) => void;
  failed: (message: string, position: number, retryAfterSec?: number) => void;
  reconnecting: (position: number) => void;
};

export class StreamPlayer {
  private cleanup?: () => void;
  private offset = 0;
  private reconnectUsed = false;
  private format: Format = "mp3";
  private active?: (format: Format, resumeAt?: number) => string;

  constructor(
    private readonly audio: StreamAudio,
    private readonly callbacks: Callbacks,
  ) {
    const switchToMP3 = () => {
      if (this.active && this.format === "opus") {
        const position = this.position;
        this.callbacks.reconnecting(position);
        this.connect("mp3", performance.now() + STREAM_TIMEOUT, position);
      }
    };
    audio.remote?.addEventListener("connecting", switchToMP3);
    audio.remote?.addEventListener("connect", switchToMP3);
  }

  get position() {
    return this.offset + this.audio.currentTime;
  }

  setLevel(level: number, muted: boolean, ios: boolean) {
    this.audio.muted = muted;
    if (!ios) this.audio.volume = Math.max(0, Math.min(1, level));
  }

  start(format: Format, url: (format: Format, resumeAt?: number) => string) {
    this.active = url;
    this.reconnectUsed = false;
    this.connect(format, performance.now() + STREAM_TIMEOUT);
  }

  pause() {
    this.active = undefined;
    this.cleanup?.();
    this.cleanup = undefined;
    this.audio.pause();
  }

  stop() {
    this.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.offset = 0;
  }

  private connect(format: Format, deadline: number, resumeAt?: number) {
    if (!this.active) return;
    this.cleanup?.();
    const url = this.active(format, resumeAt);
    this.format = format;
    this.offset = Number(new URLSearchParams(url.split("?")[1]).get("t"));
    const requestTime = performance.now();
    const controller = new AbortController();
    let started = false;
    let checking = false;
    let timeout: ReturnType<typeof setTimeout>;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    let stalledAt = 0;
    const fail = (message: string, retryAfterSec?: number) => {
      const position = this.position;
      this.stop();
      this.callbacks.failed(message, position, retryAfterSec);
    };
    const drop = () => {
      if (!started || this.reconnectUsed) return fail(unavailable);
      this.reconnectUsed = true;
      const position = this.position;
      this.callbacks.reconnecting(position);
      if (this.active)
        this.connect(format, performance.now() + STREAM_TIMEOUT, position);
    };
    const ready = () => {
      if (checking) return;
      clearTimeout(timeout);
      clearTimeout(stallTimer);
      stallTimer = undefined;
      if (started) return;
      started = true;
      this.callbacks.playing(
        this.position,
        performance.now() - requestTime,
        format,
      );
    };
    const stall = () => {
      if (!started || stallTimer) return;
      stalledAt = this.audio.currentTime;
      stallTimer = setTimeout(drop, STREAM_TIMEOUT);
    };
    const progress = () => {
      if (stallTimer && this.audio.currentTime > stalledAt) {
        clearTimeout(stallTimer);
        stallTimer = undefined;
      }
    };
    const error = async () => {
      if (checking) return;
      if (started) return drop();
      checking = true;
      let code: number | undefined;
      let retryAfter: string | null = null;
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          cache: "no-store",
        });
        code = response.status;
        retryAfter = response.headers.get("Retry-After");
        void response.body?.cancel().catch(() => {});
      } catch {}
      if (controller.signal.aborted) return;
      if (code === 503) fail(capacityNotice, capacityRetrySec(retryAfter));
      else if (format === "opus") this.connect("mp3", deadline, resumeAt);
      else fail(unavailable);
    };
    const events = {
      playing: ready,
      ended: drop,
      waiting: stall,
      stalled: stall,
      timeupdate: progress,
      error,
    };
    for (const [type, listener] of Object.entries(events))
      this.audio.addEventListener(type, listener);
    this.cleanup = () => {
      controller.abort();
      clearTimeout(timeout);
      clearTimeout(stallTimer);
      for (const [type, listener] of Object.entries(events))
        this.audio.removeEventListener(type, listener);
    };
    timeout = setTimeout(
      () => fail(unavailable),
      Math.max(0, deadline - requestTime),
    );
    this.audio.src = url;
    void this.audio.play().catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      if (cause instanceof Error && cause.name === "NotAllowedError")
        fail("Tap Play in background again to allow playback.");
      else void error();
    });
  }
}
