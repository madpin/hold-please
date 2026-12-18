// Shared render path for timed broadcasts and offline measurements.
import { Engine } from "@hold-please/engine";
import type { Scene } from "@hold-please/scene";
import type { TimelineCache } from "../director-timeline";
import { DirectorEventSource, type EventSource } from "./events";
import { createMp3Encoder, type Mp3Encoder, SAMPLE_RATE } from "./mp3";

const EMPTY = new Uint8Array();

export { SAMPLE_RATE };
export const TICK_FRAMES = SAMPLE_RATE / 10;
// Both the sample clock and the director's lookahead must advance at this offset.
export function validStartTime(t: number): boolean {
  return t >= 0 && Number.isSafeInteger(Math.ceil((t + 600) * SAMPLE_RATE));
}

type PcmSink = (left: Float32Array, right: Float32Array) => void;

export interface StreamRenderer {
  render(frames: number, pcm?: PcmSink): Uint8Array;
  prepare?(frames: number): void;
  startMp3?(): Promise<void>;
  close(): Uint8Array;
}

export class SceneRenderer implements StreamRenderer {
  private engine: Engine | null;
  private readonly left = new Float32Array(TICK_FRAMES);
  private readonly right = new Float32Array(TICK_FRAMES);
  private frames = 0;
  private preparedThrough = 0;
  private mp3Start?: Promise<void>;

  constructor(
    scene: Scene,
    private readonly startSec: number,
    private encoder?: Mp3Encoder,
    private events: EventSource = new DirectorEventSource(scene, startSec),
  ) {
    if (!validStartTime(startSec)) throw new RangeError("Invalid scene time");
    this.engine = new Engine({
      sampleRate: SAMPLE_RATE,
      seed: scene.seed,
      startSec,
    });
    this.engine.setScene(scene, 0);
  }

  startMp3() {
    if (this.encoder) return Promise.resolve();
    this.mp3Start ??= createMp3Encoder()
      .then((encoder) => {
        if (this.engine) this.encoder = encoder;
        else encoder.flush();
      })
      .finally(() => {
        this.mp3Start = undefined;
      });
    return this.mp3Start;
  }

  prepare(frames: number): void {
    if (!this.engine) throw new Error("Renderer is closed");
    const through = this.frames + frames;
    if (through <= this.preparedThrough) return;
    this.events.feed(
      this.startSec + this.frames / SAMPLE_RATE,
      this.startSec + through / SAMPLE_RATE,
      this.engine,
    );
    this.preparedThrough = through;
  }

  render(frames: number, pcm?: PcmSink): Uint8Array {
    if (!this.engine) throw new Error("Renderer is closed");
    if (!Number.isInteger(frames) || frames < 1 || frames > TICK_FRAMES)
      throw new RangeError("Invalid render size");
    if (this.frames + frames > this.preparedThrough) this.prepare(frames);
    this.engine.render(this.left, this.right, frames);
    this.frames += frames;
    const left =
      frames === TICK_FRAMES ? this.left : this.left.subarray(0, frames);
    const right =
      frames === TICK_FRAMES ? this.right : this.right.subarray(0, frames);
    pcm?.(left, right);
    return this.encoder?.encode(left, right) ?? EMPTY;
  }

  close(): Uint8Array {
    if (!this.engine) return new Uint8Array(0);
    this.engine = null;
    return this.encoder?.flush() ?? EMPTY;
  }
}

export async function createRenderer(
  scene: Scene,
  seed: number,
  startSec: number,
  mp3 = true,
  timelineCache?: TimelineCache,
): Promise<StreamRenderer> {
  const seededScene = { ...scene, seed };
  return new SceneRenderer(
    seededScene,
    startSec,
    mp3 ? await createMp3Encoder() : undefined,
    new DirectorEventSource(seededScene, startSec, timelineCache),
  );
}
