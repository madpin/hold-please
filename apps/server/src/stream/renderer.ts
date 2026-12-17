// Shared render path for timed broadcasts and offline measurements.
import { Engine } from "@hold-please/engine";
import type { Scene } from "@hold-please/scene";
import { DirectorEventSource, type EventSource } from "./events";
import { createMp3Encoder, type Mp3Encoder, SAMPLE_RATE } from "./mp3";

export { SAMPLE_RATE };
export const TICK_FRAMES = SAMPLE_RATE / 10;
// Both the sample clock and the director's lookahead must advance at this offset.
export function validStartTime(t: number): boolean {
  return t >= 0 && Number.isSafeInteger(Math.ceil((t + 600) * SAMPLE_RATE));
}

export interface StreamRenderer {
  render(frames: number): Uint8Array;
  close(): Uint8Array;
}

export class SceneRenderer implements StreamRenderer {
  private engine: Engine | null;
  private readonly left = new Float32Array(TICK_FRAMES);
  private readonly right = new Float32Array(TICK_FRAMES);
  private frames = 0;

  constructor(
    scene: Scene,
    private readonly startSec: number,
    private encoder: Mp3Encoder,
    private events: EventSource = new DirectorEventSource(scene, startSec),
  ) {
    if (!validStartTime(startSec)) throw new RangeError("Invalid scene time");
    this.engine = new Engine({ sampleRate: SAMPLE_RATE, seed: scene.seed });
    this.engine.setScene(scene);
  }

  render(frames: number): Uint8Array {
    if (!this.engine) throw new Error("Renderer is closed");
    if (!Number.isInteger(frames) || frames < 1 || frames > TICK_FRAMES)
      throw new RangeError("Invalid render size");
    this.events.feed(
      this.startSec + this.frames / SAMPLE_RATE,
      this.startSec + (this.frames + frames) / SAMPLE_RATE,
      this.engine,
    );
    this.engine.render(this.left, this.right, frames);
    this.frames += frames;
    return frames === TICK_FRAMES
      ? this.encoder.encode(this.left, this.right)
      : this.encoder.encode(
          this.left.subarray(0, frames),
          this.right.subarray(0, frames),
        );
  }

  close(): Uint8Array {
    if (!this.engine) return new Uint8Array(0);
    this.engine = null;
    return this.encoder.flush();
  }
}

export async function createRenderer(
  scene: Scene,
  seed: number,
  startSec: number,
): Promise<StreamRenderer> {
  return new SceneRenderer(
    { ...scene, seed },
    startSec,
    await createMp3Encoder(),
  );
}
