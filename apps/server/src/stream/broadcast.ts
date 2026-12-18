// Shared audio broadcast clocks, subscriber queues, and render admission.

import type { AnyScene } from "@hold-please/scene";
import type { TimelineCache } from "../director-timeline";
import { OggOpusMuxer } from "../ogg";
import { createLimiter } from "../rate-limit";
import { sceneCost } from "./mix";
import {
  createOpusEncoder,
  type OpusEncoder,
  OpusFramer,
  STREAM_OPUS_KBPS,
} from "./opus";
import {
  createRenderer,
  SAMPLE_RATE,
  type StreamRenderer,
  TICK_FRAMES,
} from "./renderer";

const RING_BYTES = 64_000;
const QUEUE_BYTES = 128_000;
const OPUS_RING_PACKETS = 4 * 50;
const OPUS_PAGE_BYTES = (STREAM_OPUS_KBPS * 1000) / 8 / 10 + 32;
const OPUS_QUEUE_BYTES = 80 * OPUS_PAGE_BYTES;
const IDLE_MS = 30_000;

interface Clock {
  now(): number;
  every(ms: number, callback: () => void): () => void;
}

const clock: Clock = {
  now: () => performance.now(),
  every(ms, callback) {
    const timer = setInterval(callback, ms);
    return () => clearInterval(timer);
  },
};

const ALEXA_LISTENERS = 40;
type Subscription = {
  alexa?: boolean;
  id: string;
  scene: AnyScene;
  seed: number;
  t: number;
  ip: string;
  signal: AbortSignal;
  sleepMin?: number;
  format?: "mp3" | "opus";
};

type Subscriber = {
  controller: ReadableStreamDefaultController<Uint8Array>;
  deadline: number;
  muxer?: OggOpusMuxer;
  remove(): void;
};

type OpusTier = {
  encoder: OpusEncoder;
  framer: OpusFramer;
  ring: Uint8Array[];
  idleSince: number;
};

export class OpusUnavailable extends Error {}

class Broadcast {
  readonly ready: Promise<void>;
  readonly subscribers = new Set<Subscriber>();
  private mp3Ring?: Uint8Array[];
  private mp3RingBytes = 0;
  private frames = 0;
  private started = 0;
  private idleSince = 0;
  private cancelTimer?: () => void;
  private renderer?: StreamRenderer;
  private stopped = false;
  private dropped = 0;
  private opus?: OpusTier;
  opusListeners = 0;

  constructor(
    renderer: Promise<StreamRenderer>,
    private clock: Clock,
    private onStop: () => void,
    private makeOpus: () => OpusEncoder,
  ) {
    this.idleSince = clock.now();
    this.ready = renderer
      .then((result) => {
        if (this.stopped) {
          result.close();
          return;
        }
        this.renderer = result;
        this.started = this.clock.now();
        this.tick();
        if (this.stopped) return;
        this.cancelTimer = this.clock.every(100, () => {
          try {
            this.tick();
          } catch {
            this.stop("render_error");
          }
        });
      })
      .catch((cause) => {
        this.stop("render_error");
        throw cause;
      });
  }

  async startMp3() {
    await this.renderer?.startMp3?.();
  }

  subscribe({ signal, sleepMin, format }: Subscription, onRemove: () => void) {
    let muxer: OggOpusMuxer | undefined;
    if (format === "opus" && !signal.aborted) {
      try {
        if (!this.opus) {
          const encoder = this.makeOpus();
          this.opus = {
            encoder,
            framer: new OpusFramer(encoder),
            ring: [],
            idleSince: 0,
          };
        }
        muxer = new OggOpusMuxer(this.opus.encoder.lookahead);
      } catch (cause) {
        this.failOpus(cause);
        throw new OpusUnavailable("Opus streaming is unavailable", { cause });
      }
    }
    if (format !== "opus" && !signal.aborted) this.mp3Ring ??= [];
    let subscriber: Subscriber;
    return new ReadableStream<Uint8Array>(
      {
        start: (controller) => {
          const abort = () => {
            subscriber.remove();
            controller.close();
          };
          subscriber = {
            controller,
            muxer,
            deadline:
              sleepMin === undefined
                ? Infinity
                : this.clock.now() + sleepMin * 60_000,
            remove: () => {
              if (!this.subscribers.delete(subscriber)) return;
              signal.removeEventListener("abort", abort);
              if (muxer && --this.opusListeners === 0 && this.opus) {
                this.opus.idleSince = this.clock.now();
                this.opus.ring.length = 0;
                this.opus.framer.reset();
              }
              onRemove();
              if (!this.subscribers.size) this.idleSince = this.clock.now();
            },
          };
          this.subscribers.add(subscriber);
          if (muxer) this.opusListeners++;
          if (signal.aborted) {
            abort();
            return;
          }
          signal.addEventListener("abort", abort, { once: true });
          if (muxer && this.opus) {
            for (const page of muxer.headers()) controller.enqueue(page);
            for (const packet of this.opus.ring) {
              const page = muxer.write(packet);
              if (page) controller.enqueue(page);
            }
          } else {
            for (const bytes of this.mp3Ring ?? []) controller.enqueue(bytes);
          }
        },
        cancel: () => subscriber.remove(),
      },
      {
        highWaterMark: muxer ? OPUS_QUEUE_BYTES : QUEUE_BYTES,
        // Charge at least 100 ms at the target bitrate so silence cannot extend the queue.
        size: (bytes) =>
          Math.max(muxer ? OPUS_PAGE_BYTES : 0, bytes?.byteLength ?? 0),
      },
    );
  }

  private tick() {
    const now = this.clock.now();
    for (const subscriber of this.subscribers) {
      if (subscriber.deadline <= now) {
        this.closeSubscriber(subscriber);
      }
    }
    if (!this.subscribers.size && now - this.idleSince >= IDLE_MS) {
      this.stop("idle");
      return;
    }
    if (
      this.opus &&
      !this.opusListeners &&
      now - this.opus.idleSince >= IDLE_MS
    )
      this.releaseOpus();
    const target =
      SAMPLE_RATE + Math.ceil(((now - this.started) * SAMPLE_RATE) / 1000);
    const renderer = this.renderer;
    while (renderer && this.frames < target) {
      // Bound timeline preparation even when a delayed tick has a long catch-up.
      const blocks = Math.min(
        10,
        Math.ceil((target - this.frames) / TICK_FRAMES),
      );
      const frames = blocks * TICK_FRAMES;
      renderer.prepare?.(frames);
      const end = this.frames + frames;
      while (this.renderer && this.frames < end) {
        const bytes = renderer.render(
          TICK_FRAMES,
          this.opusListeners ? this.encodeOpus : undefined,
        );
        this.frames += TICK_FRAMES;
        if (bytes.length) this.publishMp3(bytes);
      }
      if (!this.renderer) break;
    }
  }

  private publishMp3(bytes: Uint8Array) {
    const ring = this.mp3Ring;
    if (!ring) return;
    ring.push(bytes);
    this.mp3RingBytes += bytes.length;
    while (this.mp3RingBytes > RING_BYTES) {
      const oldest = ring.shift();
      if (oldest) this.mp3RingBytes -= oldest.length;
    }
    for (const subscriber of this.subscribers) {
      if (!subscriber.muxer) this.enqueue(subscriber, bytes);
    }
  }

  private encodeOpus = (left: Float32Array, right: Float32Array) => {
    const opus = this.opus;
    if (!opus) return;
    try {
      opus.framer.write(left, right, (packet) => {
        if (!this.opusListeners) return false;
        opus.ring.push(packet);
        if (opus.ring.length > OPUS_RING_PACKETS) opus.ring.shift();
        for (const subscriber of this.subscribers) {
          const page = subscriber.muxer?.write(packet);
          if (page) this.enqueue(subscriber, page);
        }
        return this.opusListeners > 0;
      });
    } catch (cause) {
      this.failOpus(cause);
    }
  };

  private failOpus(cause: unknown) {
    for (const subscriber of this.subscribers) {
      if (!subscriber.muxer) continue;
      subscriber.remove();
      subscriber.controller.error(cause);
    }
    this.releaseOpus();
    console.warn(JSON.stringify({ event: "stream_opus_error" }));
  }

  private releaseOpus() {
    const opus = this.opus;
    this.opus = undefined;
    try {
      opus?.encoder.free();
    } catch {
      console.warn(JSON.stringify({ event: "stream_opus_free_error" }));
    }
  }

  private closeSubscriber(subscriber: Subscriber, mp3Tail?: Uint8Array) {
    subscriber.remove();
    try {
      const tail = subscriber.muxer ? subscriber.muxer.finish() : mp3Tail;
      if (tail?.length) subscriber.controller.enqueue(tail);
      subscriber.controller.close();
    } catch (cause) {
      subscriber.controller.error(cause);
    }
  }

  private enqueue(subscriber: Subscriber, bytes: Uint8Array) {
    const { controller } = subscriber;
    controller.enqueue(bytes);
    if ((controller.desiredSize ?? 0) < 0) {
      this.dropped++;
      subscriber.remove();
      // Erroring discards unread chunks immediately, even for a stalled reader.
      controller.error(new Error("Stream subscriber exceeded its backlog"));
      console.info(
        JSON.stringify({
          event: "stream_backpressure",
          dropped: this.dropped,
        }),
      );
    }
  }

  stop(reason: string) {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelTimer?.();
    this.cancelTimer = undefined;
    const renderer = this.renderer;
    this.renderer = undefined;
    let tail: Uint8Array | undefined;
    try {
      tail = renderer?.close();
    } catch {
      reason = "encoder_close_error";
    }
    for (const subscriber of this.subscribers)
      this.closeSubscriber(subscriber, tail);
    this.releaseOpus();
    this.mp3Ring = undefined;
    this.mp3RingBytes = 0;
    this.onStop();
    console.info(
      JSON.stringify({
        event: "stream_stop",
        reason,
        dropped: this.dropped,
      }),
    );
  }
}

export class BroadcastLimit extends Error {
  constructor(
    readonly status: 503 | 429,
    readonly code: "at_capacity" | "rate_limited",
    message: string,
    readonly retryAfter: number,
  ) {
    super(message);
  }
}

type RegistryOptions = {
  maxRenders: number;
  // Cost budget for active broadcasts; defaults to maxRenders (a rain stream is 1 unit).
  maxRenderUnits?: number;
  maxListeners: number;
  clock?: Clock;
  renderer?: typeof createRenderer;
  timelineCache?: TimelineCache;
  opusEncoder?: () => OpusEncoder;
};

export class BroadcastRegistry {
  private broadcasts = new Map<string, Broadcast>();
  private byIp = new Map<string, number>();
  private seedLimit: ReturnType<typeof createLimiter>;
  private clock: Clock;
  private stopped = false;
  private units = 0;

  constructor(private options: RegistryOptions) {
    this.clock = options.clock ?? clock;
    this.seedLimit = createLimiter(2, 600_000, () => this.clock.now());
  }

  get renders() {
    return this.broadcasts.size;
  }

  get renderUnits() {
    return this.units;
  }

  get listeners() {
    let total = 0;
    for (const broadcast of this.broadcasts.values())
      total += broadcast.subscribers.size;
    return total;
  }

  get opusListeners() {
    let total = 0;
    for (const broadcast of this.broadcasts.values())
      total += broadcast.opusListeners;
    return total;
  }

  async subscribe(request: Subscription) {
    const { id, scene, seed, t, ip } = request;
    const key = `${id}:${seed}`;
    let broadcast = this.broadcasts.get(key);
    const creating = broadcast === undefined;
    const cost = broadcast ? 0 : sceneCost(scene);
    const limit = this.options.maxRenderUnits ?? this.options.maxRenders;
    if (this.stopped || (!broadcast && this.units + cost > limit + 1e-9))
      throw new BroadcastLimit(
        503,
        "at_capacity",
        "Render capacity reached",
        30,
      );
    if ((broadcast?.subscribers.size ?? 0) >= this.options.maxListeners)
      throw new BroadcastLimit(
        503,
        "at_capacity",
        "Broadcast listener capacity reached",
        30,
      );
    const count = this.byIp.get(ip) ?? 0;
    if (count >= (request.alexa ? ALEXA_LISTENERS : 4))
      throw new BroadcastLimit(
        429,
        "rate_limited",
        "Too many concurrent listeners",
        30,
      );
    if (!broadcast) {
      if (!request.alexa && seed !== scene.seed) {
        const retry = this.seedLimit.take(ip);
        if (retry)
          throw new BroadcastLimit(
            429,
            "rate_limited",
            "Too many new seed broadcasts",
            retry,
          );
      }
      const makeRenderer = this.options.renderer ?? createRenderer;
      broadcast = new Broadcast(
        makeRenderer(
          scene,
          seed,
          t,
          request.format !== "opus",
          this.options.timelineCache,
        ),
        this.clock,
        () => {
          this.broadcasts.delete(key);
          this.units = Math.max(0, this.units - cost);
        },
        this.options.opusEncoder ?? createOpusEncoder,
      );
      this.broadcasts.set(key, broadcast);
      this.units += cost;
    }
    // Reserve both slots before WASM initialization yields to another request.
    this.byIp.set(ip, count + 1);
    const release = () => {
      const remaining = (this.byIp.get(ip) ?? 1) - 1;
      if (remaining) this.byIp.set(ip, remaining);
      else this.byIp.delete(ip);
    };
    let stream: ReadableStream<Uint8Array>;
    try {
      stream = broadcast.subscribe(request, release);
    } catch (cause) {
      release();
      await broadcast.ready;
      if (creating && !broadcast.subscribers.size)
        broadcast.stop("subscription_error");
      throw cause;
    }
    await broadcast.ready;
    if (request.format !== "opus") {
      try {
        await broadcast.startMp3();
      } catch (cause) {
        await stream.cancel();
        throw cause;
      }
    }
    return stream;
  }

  stop() {
    this.stopped = true;
    this.seedLimit.stop();
    for (const broadcast of this.broadcasts.values())
      broadcast.stop("shutdown");
  }
}
