// Local-to-stream transport, sleep deadline and crossfade.
import type { Scene } from "@hold-please/scene";
import { player } from "../state/store";
import { mediaSession } from "./mediaSession";
import { gainFor } from "./outputGain";
import {
  isIOS,
  StreamPlayer,
  saveScene,
  streamFormat,
  streamUrl,
} from "./streamPlayer";

const crossfade = 0.65;
const now = () => performance.now() / 1000;

interface LocalOutput {
  time(): number;
  remaining(): number;
  fadeOut(seconds: number): void;
  restore(): void;
  suspend(): Promise<void>;
  resume(position: number, remaining: number, playing: boolean): Promise<void>;
}

export class BackgroundOutput {
  private audio?: HTMLAudioElement;
  private stream?: StreamPlayer;
  private saving?: AbortController;
  private cached?: {
    scene: Scene;
    saved: Awaited<ReturnType<typeof saveScene>>;
  };
  private position = 0;
  private end = Infinity;
  private fadeStart = 0;
  private monitor?: ReturnType<typeof setInterval>;
  private suspendTimer?: ReturnType<typeof setTimeout>;
  private stoppedLocal = false;
  private connecting = false;
  // Set by a capacity failure for the `show` that follows it.
  private retryAfterSec?: number;
  private startup = { opus: 2.7, mp3: 4.5 };
  lastHandoff: { startupMs: number; offsetErrorSec: number } | undefined;

  constructor(private readonly local: LocalOutput) {}

  get active() {
    return player.getState().background === "stream";
  }

  get time() {
    return this.connecting || this.audio?.paused
      ? this.position
      : (this.stream?.position ?? this.position);
  }

  remaining = () => Math.max(0, this.end - now());

  async toggle() {
    if (this.active) return this.returnLocal(player.getState().playing);
    if (this.saving || this.connecting) return this.cancel();
    const { scene, playing } = player.getState();
    if (!playing) return;
    const controller = new AbortController();
    this.saving = controller;
    player.setState({
      background: "connecting",
      streamNotice: "",
      streamRetryAt: null,
    });
    const timeout = setTimeout(() => {
      if (!controller.signal.aborted)
        this.show("Could not reach the server. Try again.");
    }, 8000);
    try {
      this.prepare();
      if (this.cached?.scene !== scene && isIOS(navigator)) this.unlockAudio();
      const saved =
        this.cached?.scene === scene
          ? this.cached.saved
          : await saveScene(scene, controller.signal);
      if (controller.signal.aborted) return;
      this.cached = { scene, saved };
      this.saving = undefined;
      if (!player.getState().playing || player.getState().scene !== scene)
        return this.cancel();
      this.end = now() + this.local.remaining();
      this.connect(true);
    } catch (cause) {
      if (!controller.signal.aborted)
        this.show(
          cause instanceof Error ? cause.message : "Could not save this scene.",
        );
    } finally {
      clearTimeout(timeout);
    }
  }

  private unlockAudio() {
    if (!this.audio) return;
    // Safari can require play() on this element before the save request yields.
    const wav = Uint8Array.from(
      atob("UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA=="),
      (byte) => byte.charCodeAt(0),
    );
    const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
    this.audio.src = url;
    void this.audio
      .play()
      .catch(() => {})
      .finally(() => URL.revokeObjectURL(url));
  }

  private prepare() {
    if (this.audio) return;
    this.audio = new Audio();
    this.stream = new StreamPlayer(this.audio, {
      playing: (position, startupMs, format) => {
        this.connecting = false;
        this.position = position;
        if (!this.active) {
          this.lastHandoff = {
            startupMs,
            offsetErrorSec: position - this.local.time(),
          };
          this.startup[format] = Math.max(0.1, Math.min(6, startupMs / 1000));
          this.fadeStart = now();
          this.local.fadeOut(crossfade);
          this.suspendTimer = setTimeout(() => {
            this.stoppedLocal = true;
            void this.local.suspend().catch(() => {});
          }, crossfade * 1000);
        }
        player.setState({
          background: "stream",
          playing: true,
          streamNotice: "",
          streamRetryAt: null,
        });
        this.updateLevel();
        this.metadata();
      },
      reconnecting: (position) => {
        this.position = position;
        this.connecting = true;
        if (this.remaining() <= 0.1) this.pause();
      },
      failed: (message, position, retryAfterSec) => {
        this.retryAfterSec = retryAfterSec;
        if (this.active) {
          if (!this.connecting) this.position = position;
          this.connecting = true;
          if (this.remaining() <= 0) this.pause();
          else void this.returnLocal(true, message);
        } else this.show(message);
      },
    });
  }

  private connect(fromLocal: boolean) {
    if (!this.audio || !this.stream || !this.cached) return;
    const { scene, saved } = this.cached;
    this.connecting = true;
    this.fadeStart = fromLocal ? now() : 0;
    this.stream.setLevel(
      fromLocal ? 0 : this.level(),
      player.getState().prefs.muted,
      isIOS(navigator),
    );
    this.stream.start(streamFormat(this.audio, navigator), (format, resumeAt) =>
      streamUrl(
        saved,
        format,
        fromLocal && !this.active
          ? this.local.time() + this.startup[format]
          : (resumeAt ?? this.position),
        scene.seed,
        this.remaining(),
      ),
    );
    if (!this.connecting && !this.active) return;
    clearInterval(this.monitor);
    this.monitor = setInterval(() => {
      if (this.remaining() <= 0) {
        if (this.active) this.pause();
        else this.cancel();
      } else if (this.active && !this.connecting) this.updateLevel();
    }, 40);
  }

  private level() {
    const { volume, fadeSec } = player.getState().prefs;
    return gainFor(volume) * Math.min(1, this.remaining() / fadeSec);
  }

  private updateLevel() {
    this.stream?.setLevel(
      this.level() * Math.min(1, (now() - this.fadeStart) / crossfade),
      player.getState().prefs.muted,
      isIOS(navigator),
    );
  }

  private metadata() {
    const { scene, playing } = player.getState();
    mediaSession(scene.name, playing, this.play, this.pause, () => {
      if (this.active) void this.returnLocal(false);
    });
  }

  play = () => {
    if (!this.active || this.connecting || player.getState().playing) return;
    if (this.remaining() <= 0) {
      void this.returnLocal(true, "", Infinity);
      return;
    }
    this.connect(false);
  };

  pause = () => {
    if (!this.active) return;
    this.position = this.time;
    this.stream?.pause();
    this.connecting = false;
    clearInterval(this.monitor);
    player.setState({ playing: false });
    this.metadata();
  };

  refreshLevel() {
    if (this.active && !this.connecting) this.updateLevel();
    else if (this.connecting)
      this.stream?.setLevel(
        this.active ? this.level() : 0,
        player.getState().prefs.muted,
        isIOS(navigator),
      );
  }

  cancel() {
    this.show("");
  }

  private show(message: string) {
    this.saving?.abort();
    this.saving = undefined;
    this.connecting = false;
    clearInterval(this.monitor);
    this.stream?.stop();
    const retryAfterSec = this.retryAfterSec;
    this.retryAfterSec = undefined;
    player.setState({
      background: "local",
      streamNotice: message,
      streamRetryAt:
        message && retryAfterSec !== undefined
          ? Date.now() + retryAfterSec * 1000
          : null,
    });
  }

  async returnLocal(
    playing: boolean,
    message = "",
    remaining = this.remaining(),
  ) {
    const position = this.time;
    clearTimeout(this.suspendTimer);
    this.show(message);
    if (!this.stoppedLocal && playing && message) {
      this.local.restore();
      return;
    }
    this.stoppedLocal = false;
    await this.local.resume(position, remaining, playing);
  }
}
