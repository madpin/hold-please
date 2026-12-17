// Stereo rain processor and batched audio-clock telemetry.
import { Engine, type EngineEvent } from "@hold-please/engine";
import type { Scene, TimelineChunk } from "@hold-please/scene";
import { previewCandidate } from "./previewStrike";
import { StrikeScheduler } from "./strikeScheduler";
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
  scheduler: StrikeScheduler;
  sceneOffset = 0;
  tier: 0 | 1 | 2;
  ready = false;
  eventFrame = 0;
  meterFrame = 0;
  peakL = 0;
  peakR = 0;
  constructor(options: {
    processorOptions: { scene: Scene; chunk?: TimelineChunk; tier: 0 | 1 | 2 };
  }) {
    super();
    const { scene, chunk, tier } = options.processorOptions;
    this.scene = scene;
    this.tier = tier;
    this.engine = this.makeEngine();
    this.scheduler = new StrikeScheduler(this.scene.seed);
    if (chunk) this.scheduler.push(chunk, this.engine, 0);
    this.port.onmessage = ({ data }) => {
      if (data.type === "timeline")
        this.scheduler.push(
          data.chunk,
          this.engine,
          this.sceneOffset + this.engine.timeSec,
        );
      if (data.type === "dropAfter") {
        this.scheduler.dropAfter(data.time);
        this.engine.dropTimelineAfter(data.time);
      }
      if (data.type === "previewStrike")
        this.engine.triggerStrike(previewCandidate, this.engine.timeSec);
      if (data.type === "quality" && data.tier !== this.tier) {
        this.tier = data.tier;
        this.sceneOffset += this.engine.timeSec;
        this.engine = this.makeEngine();
        this.scheduler.restore(this.engine);
        this.ready = false;
      }
      if (data.type === "restart") {
        this.scene = data.scene;
        this.sceneOffset = data.position ?? 0;
        this.tier = data.tier ?? this.tier;
        this.engine = this.makeEngine();
        this.scheduler = new StrikeScheduler(this.scene.seed);
        for (const chunk of (data.chunks ?? [data.chunk]) as TimelineChunk[])
          this.scheduler.push(chunk, this.engine, this.sceneOffset);
        this.ready = false;
      }
      if (data.type === "scene" || data.type === "params") {
        // Seed changes arrive with their first chunk after the debounce.
        this.scene = { ...data.scene, seed: this.scene.seed };
        if (data.type === "scene")
          this.engine.setScene(this.scene, data.rampSec);
        else this.engine.setParams(data.patch, data.rampSec);
      }
    };
  }
  makeEngine() {
    const engine = new Engine({
      sampleRate,
      startSec: this.sceneOffset,
      seed: this.scene.seed,
      quality: this.tier,
    });
    engine.setScene(this.scene, 0);
    return engine;
  }
  process(_: unknown, outputs: Float32Array[][]) {
    const [left, right] = outputs[0];
    if (!this.ready) {
      this.port.postMessage({
        type: "ready",
        origin: currentTime,
        sceneOffset: this.sceneOffset,
      });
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
        time: this.sceneOffset + this.engine.timeSec,
        seed: this.scene.seed,
      });
      this.peakL = 0;
      this.peakR = 0;
      this.meterFrame = currentFrame;
    }
    return true;
  }
}
registerProcessor("HoldPleaseProcessor", HoldPleaseProcessor);
