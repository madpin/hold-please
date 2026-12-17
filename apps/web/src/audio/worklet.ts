// Stereo rain processor and batched audio-clock telemetry.
import { Engine, type EngineEvent } from "@hold-please/engine";
import type { Scene } from "@hold-please/scene";
import { sortEvents } from "./timing";

declare const sampleRate: number, currentFrame: number, currentTime: number;
declare class AudioWorkletProcessor {
  port: MessagePort;
}
declare function registerProcessor(
  name: string,
  ctor: typeof HoldPleaseProcessor,
): void;
class HoldPleaseProcessor extends AudioWorkletProcessor {
  engine: Engine;
  scene: Scene;
  tier: 0 | 1 | 2 = 2;
  ready = false;
  eventFrame = 0;
  meterFrame = 0;
  peakL = 0;
  peakR = 0;
  constructor(options: { processorOptions: { scene: Scene } }) {
    super();
    this.scene = options.processorOptions.scene;
    this.engine = this.makeEngine();
    this.port.onmessage = ({ data }) => {
      if (data.type === "quality" && data.tier !== this.tier) {
        this.tier = data.tier;
        this.engine = this.makeEngine();
        this.ready = false;
      }
      if (data.type === "scene") {
        this.scene = data.scene;
        this.engine.setScene(this.scene, data.rampSec);
      }
      if (data.type === "params") {
        this.scene = data.scene;
        if (data.patch && "seed" in data.patch) {
          this.engine = this.makeEngine();
          this.ready = false;
        } else this.engine.setParams(data.patch, data.rampSec);
      }
    };
  }
  makeEngine() {
    const engine = new Engine({
      sampleRate,
      seed: this.scene.seed,
      quality: this.tier,
    });
    engine.setScene(this.scene, 0);
    return engine;
  }
  process(_: unknown, outputs: Float32Array[][]) {
    const [left, right] = outputs[0];
    if (!this.ready) {
      this.port.postMessage({ type: "ready", origin: currentTime });
      this.ready = true;
    }
    this.engine.render(left, right, left.length);
    for (let i = 0; i < left.length; i++) {
      this.peakL = Math.max(this.peakL, Math.abs(left[i]));
      this.peakR = Math.max(this.peakR, Math.abs(right[i]));
    }
    if (currentFrame - this.eventFrame >= sampleRate / 30) {
      const events: EngineEvent[] = [];
      this.engine.drainEvents(events);
      if (events.length)
        this.port.postMessage({ type: "events", events: sortEvents(events) });
      this.eventFrame = currentFrame;
    }
    if (currentFrame - this.meterFrame >= sampleRate / 15) {
      this.port.postMessage({
        type: "meters",
        peakL: this.peakL,
        peakR: this.peakR,
      });
      this.peakL = 0;
      this.peakR = 0;
      this.meterFrame = currentFrame;
    }
    return true;
  }
}
registerProcessor("HoldPleaseProcessor", HoldPleaseProcessor);
