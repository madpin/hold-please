// Audio-thread state behind the worklet: engine, rain and fire timelines, layer messages and batched telemetry.
import {
  type DeepPartial,
  Engine,
  type EngineEvent,
  type FireEngineEvent,
} from "@hold-please/engine";
import type {
  AnyScene,
  FireParams,
  FireTimelineChunk,
  TimelineChunk,
} from "@hold-please/scene";
import { type EngineLayer, LAYER_RAMP_SEC } from "./mixLayers";
import { previewCandidate } from "./previewStrike";
import { StrikeScheduler } from "./strikeScheduler";
import { sortEvents } from "./timing";

export type Tier = 0 | 1 | 2;
export type ProcessorOptions = {
  scene: AnyScene;
  chunk?: TimelineChunk;
  fireChunk?: FireTimelineChunk;
  tier: Tier;
};
export type ProcessorMessage =
  | { type: "timeline"; chunk: TimelineChunk }
  | { type: "dropAfter"; time: number }
  | { type: "previewStrike" }
  | { type: "quality"; tier: Tier }
  | {
      type: "restart";
      scene: AnyScene;
      position?: number;
      tier?: Tier;
      chunk?: TimelineChunk;
      fireChunk?: FireTimelineChunk;
    }
  | { type: "scene" | "mix"; scene: AnyScene; rampSec?: number }
  | { type: "params"; scene: AnyScene; patch: unknown; rampSec: number }
  | { type: "layer"; scene: AnyScene; layers: EngineLayer[] }
  | {
      type: "fireParams";
      scene: AnyScene;
      patch: DeepPartial<FireParams>;
      rampSec: number;
    }
  | { type: "fireTimeline"; chunk: FireTimelineChunk }
  | { type: "fireDropAfter"; time: number };
export type ProcessorPost =
  | { type: "ready"; origin: number; sceneOffset: number }
  | { type: "events"; events: EngineEvent[] }
  | { type: "fireEvents"; events: FireEngineEvent[] }
  | {
      type: "meters";
      peakL: number;
      peakR: number;
      time: number;
      seed: number;
    };

type FireOp = FireTimelineChunk | number;

export class Processor {
  engine: Engine;
  scene: AnyScene;
  scheduler: StrikeScheduler;
  sceneOffset = 0;
  tier: Tier;
  ready = false;
  eventFrame = 0;
  meterFrame = 0;
  peakL = 0;
  peakR = 0;
  // Fire chunks and drop times in arrival order, replayed into a rebuilt engine.
  private fireOps: FireOp[] = [];

  constructor(
    private readonly rate: number,
    { scene, chunk, fireChunk, tier }: ProcessorOptions,
    private readonly post: (message: ProcessorPost) => void,
  ) {
    this.scene = scene;
    this.tier = tier;
    this.engine = this.makeEngine();
    this.scheduler = new StrikeScheduler(this.scene.seed);
    if (chunk) this.scheduler.push(chunk, this.engine, 0);
    if (fireChunk) this.pushFire(fireChunk);
  }

  get time() {
    return this.sceneOffset + this.engine.timeSec;
  }

  handle(data: ProcessorMessage) {
    switch (data.type) {
      case "timeline":
        this.scheduler.push(data.chunk, this.engine, this.time);
        break;
      case "dropAfter":
        this.scheduler.dropAfter(data.time);
        this.engine.dropTimelineAfter(data.time);
        break;
      case "previewStrike":
        this.engine.triggerStrike(previewCandidate, this.engine.timeSec);
        break;
      case "quality":
        if (data.tier === this.tier) break;
        this.tier = data.tier;
        this.sceneOffset += this.engine.timeSec;
        this.engine = this.makeEngine();
        this.scheduler.restore(this.engine);
        for (const op of this.fireOps) this.applyFire(op);
        this.ready = false;
        break;
      case "restart":
        this.scene = data.scene;
        this.sceneOffset = data.position ?? 0;
        this.tier = data.tier ?? this.tier;
        this.engine = this.makeEngine();
        this.scheduler = new StrikeScheduler(this.scene.seed);
        this.fireOps = [];
        if (data.chunk)
          this.scheduler.push(data.chunk, this.engine, this.sceneOffset);
        if (data.fireChunk) this.pushFire(data.fireChunk);
        this.ready = false;
        break;
      case "scene":
      case "mix":
        this.keep(data.scene);
        this.engine.setMix(this.scene, data.rampSec);
        break;
      case "params":
        this.keep(data.scene);
        this.engine.setParams(
          data.patch as Parameters<Engine["setParams"]>[0],
          data.rampSec,
        );
        break;
      case "layer":
        this.keep(data.scene);
        for (const layer of data.layers)
          this.engine.setLayer(
            layer.type,
            layer.gain,
            layer.mute,
            LAYER_RAMP_SEC,
          );
        break;
      case "fireParams":
        this.keep(data.scene);
        this.engine.setFireParams(data.patch, data.rampSec);
        break;
      case "fireTimeline":
        this.pushFire(data.chunk);
        break;
      case "fireDropAfter":
        this.fireOps.push(data.time);
        this.applyFire(data.time);
        break;
    }
  }

  // Seed changes arrive with their first chunk in a restart after the debounce.
  private keep(scene: AnyScene) {
    this.scene = { ...scene, seed: this.scene.seed };
  }

  private pushFire(chunk: FireTimelineChunk) {
    const now = this.time;
    this.fireOps = this.fireOps.filter(
      (op) => typeof op === "number" || op.t1 > now,
    );
    while (typeof this.fireOps[0] === "number") this.fireOps.shift();
    this.fireOps.push(chunk);
    this.applyFire(chunk);
  }

  private applyFire(op: FireOp) {
    if (typeof op === "number") this.engine.dropFireTimelineAfter(op);
    else this.engine.pushFireTimeline(op);
  }

  makeEngine() {
    const engine = new Engine({
      sampleRate: this.rate,
      startSec: this.sceneOffset,
      seed: this.scene.seed,
      quality: this.tier,
    });
    engine.setMix(this.scene, 0);
    return engine;
  }

  process(
    left: Float32Array,
    right: Float32Array,
    currentFrame: number,
    currentTime: number,
  ) {
    if (!this.ready) {
      this.post({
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
    if (currentFrame - this.eventFrame >= this.rate / 30) {
      const events: EngineEvent[] = [];
      this.engine.drainEvents(events);
      if (events.length)
        this.post({ type: "events", events: sortEvents(events) });
      const fire: FireEngineEvent[] = [];
      if (this.engine.drainFireEvents(fire))
        this.post({ type: "fireEvents", events: fire });
      this.eventFrame = currentFrame;
    }
    if (currentFrame - this.meterFrame >= this.rate / 15) {
      this.post({
        type: "meters",
        peakL: this.peakL,
        peakR: this.peakR,
        time: this.time,
        seed: this.scene.seed,
      });
      this.peakL = 0;
      this.peakR = 0;
      this.meterFrame = currentFrame;
    }
  }
}
