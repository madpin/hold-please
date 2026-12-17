// Fixed-block stereo rain rendering and scene controls.
import type { Scene } from "../../scene/src/index";
import { DropBus } from "./drops/bus";
import type { Solo } from "./drops/physics";
import { Biquad } from "./dsp/biquad";
import { exp2, LN2, pow } from "./dsp/math";
import { Brown, Pink, ShotNoise, white } from "./dsp/noise";
import { hash, Rng } from "./dsp/rng";
import { EventRing } from "./events";
import { BED_TRIM, limit, PATTER_TRIM } from "./gain-staging";

import { type LightningEvent, ThunderBus } from "./thunder/bus";
import {
  acceptStrike,
  type LightningCandidate,
  type ThunderScene,
} from "./thunder/strike";

const BLOCK = 128;
const DEFAULT_RAMP = 0.5;
type DeepPartial<T> = { [K in keyof T]?: DeepPartial<T[K]> };
type TimelineChunk = { t0: number; t1: number };

export interface EngineOptions {
  sampleRate: number;
  seed: number;
  solo?: Solo;
  quality?: 0 | 1 | 2;
}

export type EngineEvent =
  | LightningEvent
  | {
      type: "glassHit" | "gust";
      pan?: number;
      x?: number;
      frame: number;
    };

function approach(value: number, target: number, alpha: number): number {
  const difference = target - value;
  return Math.abs(difference) < 1e-8 ? target : value + alpha * difference;
}

export function patterRate(intensity: number): number {
  return 200 + 2800 * pow(intensity, 1.3);
}

function distanceCutoff(distance: number): number {
  return 18000 / (1 + pow((2 * pow(400, distance)) / 120, 0.8));
}

class RainChannel {
  private readonly pink = new Pink();
  private readonly brown = new Brown();
  private readonly lowCut = new Biquad();
  private readonly highShelf = new Biquad();
  private readonly air = new Biquad();
  private readonly patterAir = new Biquad();
  private readonly band1 = new Biquad();
  private readonly band2 = new Biquad();
  private readonly lowTone = new Biquad();
  private readonly highTone = new Biquad();

  constructor(
    private readonly rate: number,
    private readonly bedRng: Rng,
    private readonly patterRng: Rng,
  ) {
    this.lowCut.configure("highpass", rate, 120);
    this.highShelf.configure("highshelf", rate, 8000, undefined, -3);
    this.band1.configure("bandpass", rate, 3000, 0.9);
    this.band2.configure("bandpass", rate, 6300, 0.9);
  }

  color(fc: number) {
    this.band1.configure("bandpass", this.rate, fc, 0.9);
    this.band2.configure("bandpass", this.rate, Math.min(12000, 2.1 * fc), 0.9);
  }

  updateCutoff(cutoff: number): void {
    this.air.configure("lowpass", this.rate, cutoff);
    // The bright patter needs stronger distance filtering as the bed recedes.
    this.patterAir.configure(
      "lowpass",
      this.rate,
      Math.max(3000, (cutoff * cutoff) / 31000),
    );
  }

  updateTone(tone: number): void {
    this.lowTone.configure("lowshelf", this.rate, 150, undefined, -4 * tone);
    this.highTone.configure("highshelf", this.rate, 6000, undefined, 5 * tone);
  }

  next(bedGain: number, grain: number, drops: number, thunder: number): number {
    const w = white(this.bedRng);
    const bed = this.highShelf.next(
      this.lowCut.next(this.pink.next(w) + this.brown.next(w)),
    );
    const excitation = white(this.patterRng);
    const patter =
      0.6 * this.band1.next(excitation) + 0.4 * this.band2.next(excitation);
    const rain = this.air.next(
      bed * bedGain + this.patterAir.next(grain * patter),
    );
    return this.highTone.next(this.lowTone.next(rain + drops + thunder));
  }
}

function finite(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

export class Engine {
  private readonly rate: number;
  private readonly mid: RainChannel;
  private readonly side: RainChannel;
  private readonly grains: ShotNoise;
  private frame = 0;
  private intensity = 0.5;
  private distance = 0.25;
  private width = 0.7;
  private tone = 0;
  private targetIntensity = this.intensity;
  private targetDistance = this.distance;
  private targetWidth = this.width;
  private targetTone = this.tone;
  private cutoff = distanceCutoff(this.distance);
  private targetCutoff = this.cutoff;
  private controlAlpha = 0;
  private cutoffAlpha = 0;
  private bedGain = 0;
  private sideGain = 0;
  private bedStep = 0;
  private sideStep = 0;
  private dirty = true;

  readonly drops: DropBus;
  readonly events = new EventRing();
  private color = 3000;

  private readonly thunder: ThunderBus;
  private readonly thunderScene: ThunderScene = {
    thunder: {
      rate: 1,
      distance: 3,
      spread: 0.5,
      power: 0.6,
      roll: 0.5,
      delayMode: "realistic",
    },
    env: { temperature: 15 },
    rain: { intensity: 0.5 },
  };
  triggerStrike(
    candidate: LightningCandidate,
    tFlashSec = candidate.t ?? this.timeSec,
  ) {
    if (!Number.isFinite(tFlashSec)) throw new RangeError("Invalid flash time");
    return this.thunder.trigger(
      candidate,
      this.thunderScene,
      Math.max(this.frame, Math.round(tFlashSec * this.rate)),
    );
  }
  offerStrike(candidate: LightningCandidate) {
    return (
      acceptStrike(candidate, this.thunderScene, this.intensity) &&
      this.triggerStrike(candidate)
    );
  }

  constructor({ sampleRate, seed, quality = 2, solo }: EngineOptions) {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new RangeError("Expected a positive sample rate");
    }
    this.rate = sampleRate;
    this.drops = new DropBus(sampleRate, seed, quality, solo, this.events);
    this.thunder = new ThunderBus(sampleRate, quality === 0);
    this.mid = new RainChannel(
      sampleRate,
      new Rng(hash(seed, 1, 0)),
      new Rng(hash(seed, 2, 0)),
    );
    this.side = new RainChannel(
      sampleRate,
      new Rng(hash(seed, 1, 1)),
      new Rng(hash(seed, 2, 1)),
    );
    this.grains = new ShotNoise(new Rng(hash(seed, 2, 2)), sampleRate);
    this.setRamp(DEFAULT_RAMP);
  }

  get timeSec(): number {
    return this.frame / this.rate;
  }

  setScene(scene: Scene, rampSec = DEFAULT_RAMP): void {
    this.setParams(scene, rampSec);
  }

  setParams(patch: DeepPartial<Scene>, rampSec = DEFAULT_RAMP): void {
    this.drops.configure(patch);
    this.targetIntensity = finite(patch.rain?.intensity, this.targetIntensity);
    this.thunderScene.rain.intensity = this.targetIntensity;
    this.thunderScene.env.temperature = finite(
      patch.env?.temperature,
      this.thunderScene.env.temperature,
    );
    const settings = this.thunderScene.thunder;
    for (const key of ["distance", "spread", "power", "roll", "rate"] as const)
      settings[key] = finite(patch.thunder?.[key], settings[key]);
    if (patch.thunder?.delayMode) settings.delayMode = patch.thunder.delayMode;
    this.targetDistance = finite(patch.rain?.distance, this.targetDistance);
    this.targetWidth = finite(patch.rain?.width, this.targetWidth);
    this.targetTone = finite(patch.master?.tone, this.targetTone);
    this.targetCutoff = distanceCutoff(this.targetDistance);
    if (this.frame === 0) {
      // Nothing has played yet, so there is no sound to ramp from.
      this.intensity = this.targetIntensity;
      this.distance = this.targetDistance;
      this.width = this.targetWidth;
      this.tone = this.targetTone;
      this.cutoff = this.targetCutoff;
      this.dirty = true;
    }
    this.setRamp(
      Number.isFinite(rampSec) ? Math.max(0, rampSec) : DEFAULT_RAMP,
    );
  }

  private setRamp(seconds: number): void {
    // At 6.25 time constants the ramp has covered over 99% of the step.
    this.controlAlpha =
      seconds === 0
        ? 1
        : 1 - exp2(-BLOCK / (LN2 * this.rate * Math.max(0.08, seconds / 6.25)));
    this.cutoffAlpha =
      seconds === 0
        ? 1
        : 1 - exp2(-BLOCK / (LN2 * this.rate * Math.max(0.3, seconds / 6.25)));
  }

  private updateBlock(): void {
    const intensity = approach(
      this.intensity,
      this.targetIntensity,
      this.controlAlpha,
    );
    const distance = approach(
      this.distance,
      this.targetDistance,
      this.controlAlpha,
    );
    const width = approach(this.width, this.targetWidth, this.controlAlpha);
    const tone = approach(this.tone, this.targetTone, this.controlAlpha);
    const cutoff = approach(this.cutoff, this.targetCutoff, this.cutoffAlpha);
    const initialize = this.frame === 0;
    this.drops.block(this.frame, intensity, distance, width, this.controlAlpha);
    const color = initialize
      ? this.drops.mix.centroid
      : approach(this.color, this.drops.mix.centroid, this.cutoffAlpha);
    if (initialize || color !== this.color) {
      this.color = color;
      this.mid.color(color);
      this.side.color(color);
    }
    const level = 0.25 + 0.75 * pow(intensity, 0.7);

    if (this.dirty || intensity !== this.intensity) {
      const rate = patterRate(intensity);
      const tau = 0.008 - 0.007 * intensity;
      this.grains.configure(
        rate,
        tau,
        PATTER_TRIM * level * Math.sqrt(2 / (rate * tau)),
      );
    }
    if (this.dirty || cutoff !== this.cutoff) {
      this.mid.updateCutoff(cutoff);
      this.side.updateCutoff(cutoff);
    }
    if (this.dirty || tone !== this.tone) {
      this.mid.updateTone(tone);
      this.side.updateTone(tone);
    }

    const gain = (BED_TRIM * level) / Math.sqrt(1 + 0.2 * pow(400, distance));
    const spread = width * (1 - 0.4 * distance);
    if (initialize) {
      this.bedGain = gain;
      this.sideGain = spread;
    }
    this.bedStep = (gain - this.bedGain) / BLOCK;
    this.sideStep = (spread - this.sideGain) / BLOCK;
    if (this.controlAlpha === 1) {
      this.bedGain = gain;
      this.sideGain = spread;
      this.bedStep = 0;
      this.sideStep = 0;
    }
    this.intensity = intensity;
    this.distance = distance;
    this.width = width;
    this.tone = tone;
    this.cutoff = cutoff;
    this.dirty = false;
  }

  render(left: Float32Array, right: Float32Array, frames: number): void {
    if (
      !Number.isInteger(frames) ||
      frames < 0 ||
      frames > Math.min(left.length, right.length)
    ) {
      throw new RangeError("Invalid render frame count");
    }
    let offset = 0;
    while (offset < frames) {
      const position = this.frame % BLOCK;
      if (position === 0) this.updateBlock();
      const count = Math.min(frames - offset, BLOCK - position);
      const end = offset + count;
      let n = position;
      while (offset < end) {
        const grain = this.grains.next();
        this.bedGain += this.bedStep;
        this.sideGain += this.sideStep;
        this.thunder.next(this.frame + offset - (end - count));
        const l = this.drops.left[n],
          r = this.drops.right[n++];
        const gain = this.drops.solo ? 0 : this.bedGain,
          patter = this.drops.solo ? 0 : grain;
        const mid = this.mid.next(
          gain,
          patter,
          (l + r) * 0.5,
          (this.thunder.left + this.thunder.right) * 0.5,
        );
        const side = this.side.next(
          gain * this.sideGain,
          patter * this.sideGain,
          (l - r) * 0.5,
          (this.thunder.left - this.thunder.right) * 0.5,
        );
        left[offset] = limit(mid + side);
        right[offset] = limit(mid - side);
        offset++;
      }
      this.frame += count;
    }
  }

  pushTimeline(_chunk: TimelineChunk): void {}
  dropTimelineAfter(_tSec: number): void {}
  setQuietWindows(_windows: [number, number][]): void {}
  drainEvents(out: EngineEvent[]): number {
    return this.events.drain(out, this.frame) + this.thunder.drain(out);
  }
}
