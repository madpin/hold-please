// Shared MP3 broadcast clocks, subscriber queues, and render admission.

import type { Scene } from "@hold-please/scene";
import { createLimiter } from "../rate-limit";
import {
  createRenderer,
  SAMPLE_RATE,
  type StreamRenderer,
  TICK_FRAMES,
} from "./renderer";

const RING_BYTES = 64_000;
const QUEUE_BYTES = 128_000;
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

type Subscription = {
  id: string;
  scene: Scene;
  seed: number;
  t: number;
  ip: string;
  signal: AbortSignal;
  sleepMin?: number;
};

type Subscriber = {
  controller: ReadableStreamDefaultController<Uint8Array>;
  deadline: number;
  remove(): void;
};

class Broadcast {
  readonly ready: Promise<void>;
  readonly subscribers = new Set<Subscriber>();
  private ring: Uint8Array[] = [];
  private ringBytes = 0;
  private frames = 0;
  private started = 0;
  private idleSince = 0;
  private cancelTimer?: () => void;
  private renderer?: StreamRenderer;
  private stopped = false;
  private dropped = 0;

  constructor(
    private key: string,
    renderer: Promise<StreamRenderer>,
    private clock: Clock,
    private onStop: () => void,
  ) {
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

  subscribe({ signal, sleepMin }: Subscription, onRemove: () => void) {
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
            deadline:
              sleepMin === undefined
                ? Infinity
                : this.clock.now() + sleepMin * 60_000,
            remove: () => {
              if (!this.subscribers.delete(subscriber)) return;
              signal.removeEventListener("abort", abort);
              onRemove();
              if (!this.subscribers.size) this.idleSince = this.clock.now();
            },
          };
          this.subscribers.add(subscriber);
          if (signal.aborted) {
            abort();
            return;
          }
          signal.addEventListener("abort", abort, { once: true });
          for (const bytes of this.ring) controller.enqueue(bytes);
        },
        cancel: () => subscriber.remove(),
      },
      { highWaterMark: QUEUE_BYTES, size: (bytes) => bytes?.byteLength ?? 0 },
    );
  }

  private tick() {
    const now = this.clock.now();
    for (const subscriber of this.subscribers) {
      if (subscriber.deadline <= now) {
        subscriber.remove();
        subscriber.controller.close();
      }
    }
    if (!this.subscribers.size && now - this.idleSince >= IDLE_MS) {
      this.stop("idle");
      return;
    }
    const target =
      SAMPLE_RATE + Math.ceil(((now - this.started) * SAMPLE_RATE) / 1000);
    while (this.renderer && this.frames < target) {
      // Fixed windows keep the director and DSP independent of timer jitter.
      const bytes = this.renderer.render(TICK_FRAMES);
      this.frames += TICK_FRAMES;
      if (bytes.length) this.publish(bytes);
    }
  }

  private publish(bytes: Uint8Array) {
    this.ring.push(bytes);
    this.ringBytes += bytes.length;
    while (this.ringBytes > RING_BYTES) {
      const oldest = this.ring.shift();
      if (oldest) this.ringBytes -= oldest.length;
    }
    for (const subscriber of this.subscribers) {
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
            key: this.key,
            dropped: this.dropped,
          }),
        );
      }
    }
  }

  stop(reason: string) {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelTimer?.();
    this.cancelTimer = undefined;
    const renderer = this.renderer;
    this.renderer = undefined;
    try {
      const tail = renderer?.close();
      if (tail?.length && this.subscribers.size) this.publish(tail);
    } catch {
      reason = "encoder_close_error";
    }
    for (const subscriber of this.subscribers) {
      subscriber.remove();
      subscriber.controller.close();
    }
    this.ring = [];
    this.ringBytes = 0;
    this.onStop();
    console.info(
      JSON.stringify({
        event: "stream_stop",
        key: this.key,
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
  maxListeners: number;
  clock?: Clock;
  renderer?: typeof createRenderer;
};

export class BroadcastRegistry {
  private broadcasts = new Map<string, Broadcast>();
  private byIp = new Map<string, number>();
  private seedLimit: ReturnType<typeof createLimiter>;
  private clock: Clock;
  private stopped = false;

  constructor(private options: RegistryOptions) {
    this.clock = options.clock ?? clock;
    this.seedLimit = createLimiter(2, 600_000, () => this.clock.now());
  }

  get renders() {
    return this.broadcasts.size;
  }

  get listeners() {
    let total = 0;
    for (const broadcast of this.broadcasts.values())
      total += broadcast.subscribers.size;
    return total;
  }

  async subscribe(request: Subscription) {
    const { id, scene, seed, t, ip } = request;
    const key = `${id}:${seed}`;
    let broadcast = this.broadcasts.get(key);
    if (this.stopped || (!broadcast && this.renders >= this.options.maxRenders))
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
    if (count >= 4)
      throw new BroadcastLimit(
        429,
        "rate_limited",
        "Too many concurrent listeners",
        30,
      );
    if (!broadcast) {
      if (seed !== scene.seed) {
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
        key,
        makeRenderer(scene, seed, t),
        this.clock,
        () => {
          this.broadcasts.delete(key);
        },
      );
      this.broadcasts.set(key, broadcast);
    }
    // Reserve both slots before WASM initialization yields to another request.
    this.byIp.set(ip, count + 1);
    const stream = broadcast.subscribe(request, () => {
      const remaining = (this.byIp.get(ip) ?? 1) - 1;
      if (remaining) this.byIp.set(ip, remaining);
      else this.byIp.delete(ip);
    });
    await broadcast.ready;
    return stream;
  }

  stop() {
    this.stopped = true;
    this.seedLimit.stop();
    for (const broadcast of this.broadcasts.values())
      broadcast.stop("shutdown");
  }
}
