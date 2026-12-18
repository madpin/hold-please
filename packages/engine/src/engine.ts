// Fixed-block stereo rain rendering and scene controls.
import type {
  AnyScene,
  FireParams,
  FireTimelineChunk,
  Scene,
  TimelineChunk,
} from "../../scene/src/index";
import { DropBus } from "./drops/bus";
import type { Solo } from "./drops/physics";
import { Biquad } from "./dsp/biquad";
import { exp2, LN2, pow } from "./dsp/math";
import { Brown, Pink, ShotNoise, white } from "./dsp/noise";
import { hash, Rng } from "./dsp/rng";
import { defaultSpaces, EnvironmentChannel } from "./environment";
import { EventRing } from "./events";
import { AirTilt, FarField, octavesBeyond100, tiltCorner } from "./far-field";
import { newFireParams } from "./fire/defaults";
import { type FireEngineEvent, FireEventRing } from "./fire/events";
import { FireTimeline } from "./fire/timeline";
import { FireVoice } from "./fire/voice";
import {
  BED_TRIM,
  DIRECTED_HEADROOM,
  FIRE_HEADROOM,
  HEADROOM,
  limit,
  PAIR_TRIM_DB,
  PATTER_TRIM,
  profileGain,
} from "./gain-staging";
import { Reverb } from "./reverb";
import { type LightningEvent, ThunderBus } from "./thunder/bus";
import {
  acceptStrike,
  type LightningCandidate,
  type ThunderScene,
} from "./thunder/strike";
import { Timeline } from "./timeline";
import { WindBus } from "./wind";

const BLOCK = 128;
const REFERENCE_LOSS = Math.sqrt(1 + 0.2 * pow(400, 0.25));
const DEFAULT_RAMP = 0.5;
const COMPENSATION_SEC = 2;
const WOBBLE_SEC = 8;
// Measured K-weighted loudness (dB) of bed and patter at distance 0, 0.1, … 1,
// gains held: what the distance lowpass alone takes away, per listener.
const BRIGHTNESS = {
  open: [2.55, 2.33, 2.02, 1.58, 0.94, 0, -1.34, -2.32, -2.74, -3.43, -4.56],
  porch: [1.96, 1.79, 1.55, 1.23, 0.74, 0, -1.1, -1.96, -2.32, -2.9, -3.91],
  indoors: [0.84, 0.73, 0.61, 0.47, 0.28, 0, -0.45, -0.83, -1.03, -1.29, -1.61],
  car: [0.54, 0.44, 0.35, 0.25, 0.14, 0, -0.22, -0.43, -0.56, -0.73, -0.93],
  tent: [0.8, 0.69, 0.58, 0.45, 0.28, 0, -0.55, -1.08, -1.24, -1.56, -2.22],
} as const satisfies Record<Scene["env"]["listener"], readonly number[]>;

function brightness(table: readonly number[], distance: number) {
  const x = Math.max(0, Math.min(9.999, 10 * distance));
  const n = Math.floor(x);
  return table[n] + (table[n + 1] - table[n]) * (x - n);
}
export type DeepPartial<T> = { [K in keyof T]?: DeepPartial<T[K]> };

export interface EngineOptions {
  pairTrimDb?: number;
  debugFinite?: boolean;
  sampleRate: number;
  startSec?: number;
  seed: number;
  solo?: Solo | "wind";
  quality?: 0 | 1 | 2;
  /** Disable scratch thunder warm-up for cold-start comparisons. */
  warmup?: boolean;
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

const LAYER_RAMP = 0.2;
const FIRE_SPACES = {
  living: "room",
  outdoors: "field",
  cabin: "cabin",
  hall: "hall",
} as const;

class BlockRamp {
  private remaining = 0;
  target: number;
  constructor(public value: number) {
    this.target = value;
  }
  set(target: number, blocks: number) {
    if (blocks === 0) this.value = target;
    if (this.target === target && blocks !== 0) return;
    this.target = target;
    this.remaining = blocks;
  }
  step() {
    if (this.remaining > 0) {
      this.value =
        this.remaining === 1
          ? this.target
          : approach(this.value, this.target, 1 / this.remaining);
      this.remaining--;
    }
    return this.value;
  }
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
    private readonly field: FarField,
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

  private flatTone = true;

  updateTone(tone: number): void {
    this.flatTone = tone === 0;
    if (this.flatTone) {
      this.lowTone.reset();
      this.highTone.reset();
      return;
    }
    this.lowTone.configure("lowshelf", this.rate, 150, undefined, -4 * tone);
    this.highTone.configure("highshelf", this.rate, 6000, undefined, 5 * tone);
  }

  bed = 0;
  contact = 0;

  master(sample: number) {
    return this.flatTone
      ? sample
      : this.highTone.next(this.lowTone.next(sample));
  }

  next(bedGain: number, grain: number, panBed = 0): number {
    const w = white(this.bedRng);
    const bed = this.highShelf.next(
      this.lowCut.next(this.pink.next(w) + this.brown.next(w)),
    );
    const excitation = white(this.patterRng);
    const patter =
      0.6 * this.band1.nextBandpass(excitation) +
      0.4 * this.band2.nextBandpass(excitation);
    this.bed = bed * bedGain;
    this.contact = grain * excitation;
    return this.field.next(
      this.air.next(this.bed + panBed + this.patterAir.next(grain * patter)),
    );
  }

  updateFar(octaves: number, base: number, stereo: number): void {
    this.field.block(octaves, base, stereo);
  }
}

function finite(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

export class Engine {
  private readonly rate: number;
  private readonly quality: 0 | 1 | 2;
  private readonly debugFinite: boolean;
  private readonly pairTrim: number;
  private readonly pairGain = new BlockRamp(1);
  private readonly rainGain = new BlockRamp(1);
  private readonly fireGain = new BlockRamp(0);
  private readonly firePresence = new BlockRamp(0);
  private rainPresent = true;
  private firePresent = false;
  private rainMul = 1;
  private windowOpen = 0;
  private fire: FireVoice | null = null;
  private fireParams?: FireParams;
  private fireTimeline?: FireTimeline;
  private fireEvents?: FireEventRing;
  private readonly fireContext = {
    frame: 0,
    timeSec: 0,
    windGust: 0,
    windSpeed: 0,
    rainPresent: true,
    rainLevel: 0,
    layerGain: 0,
    quality: 2 as 0 | 1 | 2,
  };
  private timeline?: Timeline;
  private readonly seed: number;
  private readonly startSec: number;
  private nextCandidateFrame = Infinity;
  private stormGain = 1;
  private headroom = HEADROOM;
  private fireHeadroomMix = 0;
  private baseIntensity = 0.5;
  private variability = 0.35;
  private quietWindows: [number, number][] = [];
  private readonly mid: RainChannel;
  private readonly side: RainChannel;
  private readonly grains: ShotNoise;
  private frame = 0;
  private intensity = 0.5;
  private distance = 0.25;
  private baseDistance = this.distance;
  private level = 0;
  private dropGain = 1;
  private brightGain = 1;
  private wobble = 0;
  private readonly slowAlpha: number;
  private readonly wobbleAlpha: number;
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

  private readonly wind: WindBus;
  private readonly windBuffer = new Float64Array(BLOCK);
  private readonly dryMid = new Float64Array(BLOCK);
  private readonly drySide = new Float64Array(BLOCK);
  private readonly ambienceSend = new Float64Array(BLOCK);
  private readonly envMid: EnvironmentChannel;
  private readonly envSide: EnvironmentChannel;
  private readonly reverb: Reverb;
  private readonly solo: EngineOptions["solo"];
  private readonly rich: boolean;
  private readonly windAir = new Biquad();
  private readonly windTilt = new AirTilt();
  private readonly wetHigh = new Biquad();
  private wetShaped = false;
  private farTrim = 1;
  private listener: Scene["env"]["listener"] = "open";
  private space: Scene["env"]["space"] = "auto";
  private targetWet = 0.5;
  private wet = 0.5;
  private rainSend = 0;
  private localPatter = 0;
  private reflectionGain = 1;
  private thunderSend = 0.5;

  readonly drops: DropBus;
  readonly events = new EventRing();
  private color = 3000;

  private thunder: ThunderBus;
  private thunderUsed = false;
  private readonly pastThunder: EngineEvent[] = [];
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
    if (!(this.frame === 0 ? this.rainGain.target : this.rainMul)) return false;
    this.thunderUsed = true;
    return this.thunder.trigger(
      candidate,
      this.thunderScene,
      Math.max(this.frame, Math.round(tFlashSec * this.rate)),
      this.timeline?.curve("tdist", this.startSec + tFlashSec) ?? 1,
      this.quietWindows,
      this.startSec,
    );
  }
  private liveIntensity(
    t: number,
    m = this.timeline?.curve("intensity", t) ?? 1,
  ) {
    // The engine owns variability. The director supplies unit-depth wobble,
    // smoothed here so it drifts over tens of seconds rather than seconds.
    return Math.max(
      0,
      Math.min(
        1,
        this.baseIntensity * m * (1 + 0.4 * this.variability * this.wobble),
      ),
    );
  }

  offerStrike(
    candidate: LightningCandidate,
    flashSec = candidate.t ?? this.timeSec,
  ) {
    return (
      acceptStrike(
        candidate,
        this.thunderScene,
        this.liveIntensity(this.startSec + flashSec),
      ) && this.triggerStrike(candidate, flashSec)
    );
  }

  constructor({
    sampleRate,
    seed,
    startSec = 0,
    quality = 2,
    warmup = true,
    pairTrimDb = PAIR_TRIM_DB,
    debugFinite = false,
    solo,
  }: EngineOptions) {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new RangeError("Expected a positive sample rate");
    }
    this.rate = sampleRate;
    this.quality = this.fireContext.quality = quality;
    this.debugFinite = debugFinite;
    this.pairTrim = exp2(
      (finite(pairTrimDb, PAIR_TRIM_DB) * Math.LOG2E * Math.LN10) / 20,
    );
    this.seed = seed;
    this.startSec = startSec;
    this.solo = solo;
    this.wind = new WindBus(sampleRate, seed, this.events);
    this.envMid = new EnvironmentChannel(sampleRate);
    this.envSide = new EnvironmentChannel(sampleRate);
    this.reverb = new Reverb(sampleRate, quality);
    this.drops = new DropBus(
      sampleRate,
      seed,
      quality,
      solo === "wind" ? undefined : solo,
      this.events,
    );
    if (warmup && solo !== "wind") ThunderBus.warmup(sampleRate, quality === 0);
    this.thunder = new ThunderBus(sampleRate, quality === 0);
    this.mid = new RainChannel(
      sampleRate,
      new Rng(hash(seed, 1, 0)),
      new Rng(hash(seed, 2, 0)),
      new FarField(
        sampleRate,
        new Rng(hash(seed, 21, 0)),
        new Rng(hash(seed, 22, 0)),
        quality === 2,
        false,
      ),
    );
    this.side = new RainChannel(
      sampleRate,
      new Rng(hash(seed, 1, 1)),
      new Rng(hash(seed, 2, 1)),
      new FarField(
        sampleRate,
        new Rng(hash(seed, 21, 1)),
        new Rng(hash(seed, 22, 1)),
        quality === 2,
        true,
      ),
    );
    this.rich = quality === 2;
    this.grains = new ShotNoise(new Rng(hash(seed, 2, 2)), sampleRate);
    this.slowAlpha = 1 - exp2(-BLOCK / (LN2 * sampleRate * COMPENSATION_SEC));
    this.wobbleAlpha = 1 - exp2(-BLOCK / (LN2 * sampleRate * WOBBLE_SEC));
    this.setRamp(DEFAULT_RAMP);
  }

  get timeSec(): number {
    return this.frame / this.rate;
  }

  setScene(scene: Scene, rampSec?: number): void {
    this.setMix(scene, rampSec);
  }

  setMix(mix: AnyScene, rampSec?: number): void {
    // Layer fades default to 200 ms independently of scene parameter smoothing.
    const layerRamp = rampSec ?? LAYER_RAMP;
    if (!("layers" in mix)) {
      this.setParams(mix, rampSec);
      this.setLayer("rain", 0, false, layerRamp);
      this.removeLayer("fire", layerRamp);
      return;
    }
    const rain = mix.layers.find((layer) => layer.type === "rain");
    const fire = mix.layers.find((layer) => layer.type === "fire");
    const solo = mix.layers.some((layer) => layer.solo);
    this.setParams({ ...mix.shared, ...rain?.params }, rampSec);
    if (rain)
      this.setLayer(
        "rain",
        rain.gain,
        rain.mute || (solo && !rain.solo),
        layerRamp,
      );
    else this.removeLayer("rain", layerRamp);
    if (fire) {
      this.setFireParams(fire.params, rampSec);
      this.setLayer(
        "fire",
        fire.gain,
        fire.mute || (solo && !fire.solo),
        layerRamp,
      );
    } else this.removeLayer("fire", layerRamp);
  }

  private rampBlocks(seconds: number) {
    return this.frame === 0
      ? 0
      : Math.ceil(
          (Math.max(0, finite(seconds, LAYER_RAMP)) * this.rate) / BLOCK,
        );
  }

  private refreshPairGain() {
    this.pairGain.set(
      this.rainPresent && this.firePresent ? this.pairTrim : 1,
      this.rampBlocks(1),
    );
  }

  setLayer(
    type: "rain" | "fire",
    gain: number,
    mute: boolean,
    rampSec = LAYER_RAMP,
  ): void {
    const target = mute
      ? 0
      : exp2(
          (Math.max(-24, Math.min(6, finite(gain, 0))) *
            Math.LOG2E *
            Math.LN10) /
            20,
        );
    const blocks = this.rampBlocks(rampSec);
    if (type === "rain") {
      // A paused bus can contain scheduled onsets in the past. Resume with a fresh
      // pool on the control path and preserve notifications already played.
      if (target && this.rainMul === 0 && this.thunderUsed) {
        this.thunder.drain(this.pastThunder);
        this.thunder = new ThunderBus(this.rate, this.quality === 0);
        this.thunderUsed = false;
      }
      this.rainPresent = true;
      this.rainGain.set(target, blocks);
    } else {
      this.firePresent = true;
      if (!this.fire) {
        this.fireEvents ??= new FireEventRing();
        this.fireTimeline ??= new FireTimeline(this.seed);
        this.fire = new FireVoice({
          rate: this.rate,
          seed: this.seed,
          quality: this.quality,
          debugFinite: this.debugFinite,
          ring: this.fireEvents,
          timeline: this.fireTimeline,
        });
        if (this.fireParams) this.fire.setParams(this.fireParams, 0);
      }
      this.fireGain.set(target, blocks);
      this.firePresence.set(Number(!mute), blocks);
      this.resolveSpace();
    }
    this.refreshPairGain();
  }

  removeLayer(type: "rain" | "fire", rampSec = LAYER_RAMP): void {
    if (type === "rain") {
      this.rainPresent = false;
      this.rainGain.set(0, this.rampBlocks(rampSec));
    } else {
      this.firePresent = false;
      const blocks = this.rampBlocks(rampSec);
      this.fireGain.set(0, blocks);
      this.firePresence.set(0, blocks);
      if (!this.fireGain.value) this.fire = null;
      this.resolveSpace();
    }
    this.refreshPairGain();
  }

  setFireParams(patch: DeepPartial<FireParams>, rampSec = DEFAULT_RAMP): void {
    this.fireParams ??= newFireParams();
    const params = this.fireParams;
    for (const group of Object.keys(patch) as (keyof FireParams)[]) {
      const values = patch[group];
      if (!values || !Object.hasOwn(params, group)) continue;
      const target: Record<string, string | number> = params[group];
      for (const [key, value] of Object.entries(values)) {
        if (
          Object.hasOwn(target, key) &&
          (typeof value === "string" || Number.isFinite(value))
        )
          target[key] = value;
      }
    }
    this.fire?.setParams(
      patch,
      this.frame === 0 ? 0 : finite(rampSec, DEFAULT_RAMP),
    );
    this.resolveSpace();
  }

  private resolveSpace(): void {
    const resolved =
      this.space === "auto" ? defaultSpaces[this.listener] : this.space;
    if (this.space === "auto" && this.firePresent && this.fireGain.target > 0) {
      this.reverb.setSpace(FIRE_SPACES[this.fireParams?.room.kind ?? "living"]);
    } else this.reverb.setSpace(resolved);
  }

  pushFireTimeline(chunk: FireTimelineChunk): void {
    this.fireTimeline ??= new FireTimeline(this.seed);
    this.fireTimeline.push(chunk, this.startSec + this.timeSec);
  }
  dropFireTimelineAfter(tSec: number): void {
    this.fireTimeline?.dropAfter(tSec);
  }
  drainFireEvents(out: FireEngineEvent[], beforeFrame = this.frame): number {
    return this.fireEvents?.drain(out, beforeFrame) ?? 0;
  }

  setParams(patch: DeepPartial<Scene>, rampSec = DEFAULT_RAMP): void {
    this.drops.configure(patch);
    this.wind.configure(patch);
    this.listener = patch.env?.listener ?? this.listener;
    this.space = patch.env?.space ?? this.space;
    this.resolveSpace();
    this.targetWet = finite(patch.env?.reverb, this.targetWet);
    this.variability = finite(patch.rain?.variability, this.variability);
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
      this.baseIntensity = this.intensity = this.targetIntensity;
      this.distance = this.baseDistance = this.targetDistance;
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
    this.baseIntensity = approach(
      this.baseIntensity,
      this.targetIntensity,
      this.controlAlpha,
    );
    const t = this.startSec + this.timeSec;
    const timeline = this.timeline;
    const segment = timeline?.at(t);
    let intensity = this.baseIntensity,
      targetDistance = this.targetDistance;
    let targetCutoff = this.targetCutoff,
      m = 1,
      gust = 0.5;
    this.headroom = HEADROOM;
    this.stormGain = 1;
    this.wobble = approach(
      this.wobble,
      segment ? (timeline?.curve("wobble", t, segment) ?? 0) : 0,
      this.frame === 0 ? 1 : this.wobbleAlpha,
    );
    if (timeline && segment) {
      this.headroom = DIRECTED_HEADROOM;
      m = timeline.curve("intensity", t, segment);
      gust = timeline.curve("gust", t, segment);
      this.stormGain = profileGain(m);
      intensity = this.liveIntensity(t, m);
      const offset = timeline.curve("distance", t, segment);
      if (offset !== 0) {
        targetDistance = Math.max(0, Math.min(1, targetDistance + offset));
        targetCutoff = distanceCutoff(targetDistance);
      }
    }
    const distance = approach(this.distance, targetDistance, this.controlAlpha);
    // Level follows the user's base intensity and distance; the director's
    // deviation from them changes density, brightness and closeness only.
    const baseDistance = approach(
      this.baseDistance,
      this.targetDistance,
      this.controlAlpha,
    );
    const width = approach(this.width, this.targetWidth, this.controlAlpha);
    const tone = approach(this.tone, this.targetTone, this.controlAlpha);
    const cutoff = approach(this.cutoff, targetCutoff, this.cutoffAlpha);
    const initialize = this.frame === 0;
    const alpha = initialize ? 1 : this.controlAlpha;
    const cutoffAlpha = initialize ? 1 : this.cutoffAlpha;
    this.envMid.update(this.listener, alpha, cutoffAlpha);
    this.envSide.update(this.listener, alpha, cutoffAlpha);
    this.wet = approach(this.wet, this.targetWet, alpha);
    // Local impacts excite the pane or cabin roof through the listener transmission filter.
    this.localPatter = approach(
      this.localPatter,
      this.listener === "car" ? 2.7 : this.listener === "indoors" ? 1.4 : 0,
      alpha,
    );
    // Diffuse reflections do not incur the direct bed's geometric distance loss.
    const geometricLoss = Math.sqrt(1 + 0.2 * pow(400, baseDistance));
    this.reflectionGain = Math.max(1, geometricLoss / REFERENCE_LOSS);
    const octaves = octavesBeyond100(distance);
    const baseOctaves = octavesBeyond100(baseDistance);
    // Beyond 100 m the diffuse wash keeps falling instead of rising again. Like the rest
    // of the level law it follows the user's distance: the director changes texture only.
    this.farTrim =
      baseOctaves > 0
        ? exp2(-1.4 * pow(baseOctaves, 1.2) * 0.16609640474436813)
        : 1;
    this.rainSend = (0.08 + 0.5 * baseDistance) * this.farTrim;
    this.thunderSend = approach(
      this.thunderSend,
      0.25 + 0.5 * this.thunderScene.thunder.roll,
      alpha,
    );
    this.reverb.block();
    const previousGust = this.wind.gust;
    if (!this.solo || this.solo === "wind") {
      this.wind.block(this.frame, alpha, cutoffAlpha, m, gust, !!segment);
      for (let i = 0; i < BLOCK; i++) this.windBuffer[i] = this.wind.next();
    }
    const previousRainMul = this.rainMul;
    const pair = this.pairGain.step();
    this.rainMul = this.rainGain.step() * pair;
    this.stormGain *= this.rainMul;
    if (this.rainMul && this.solo !== "wind")
      this.drops.block(
        this.frame,
        intensity,
        distance,
        width,
        this.controlAlpha,
      );
    // More or fewer close drops change density, not level.
    // Capped at ±3 dB: louder sparse drops would trade pumping for spikes.
    const dropTarget = Math.max(
      Math.SQRT1_2,
      Math.min(
        Math.SQRT2,
        Math.sqrt(
          this.drops.power(this.baseIntensity, baseDistance) /
            this.drops.power(intensity, distance),
        ),
      ),
    );
    const table = BRIGHTNESS[this.listener];
    const brightTarget = exp2(
      (brightness(table, baseDistance) - brightness(table, distance)) *
        0.16609640474436813,
    );
    const slow = initialize ? 1 : this.slowAlpha;
    this.dropGain = approach(this.dropGain, dropTarget, slow);
    const brightGain = approach(this.brightGain, brightTarget, slow);
    const color = initialize
      ? this.drops.mix.centroid
      : approach(this.color, this.drops.mix.centroid, this.cutoffAlpha);
    if (initialize || color !== this.color) {
      this.color = color;
      this.mid.color(color);
      this.side.color(color);
    }
    const level = 0.25 + 0.75 * pow(this.baseIntensity, 0.7);

    if (
      this.rainMul &&
      (this.dirty ||
        intensity !== this.intensity ||
        level !== this.level ||
        brightGain !== this.brightGain ||
        previousRainMul !== this.rainMul ||
        this.wind.gust !== previousGust)
    ) {
      const rate = patterRate(intensity) * (1 + 0.35 * this.wind.gust);
      const tau = 0.008 - 0.007 * intensity;
      const base =
        patterRate(this.baseIntensity) * (0.008 - 0.007 * this.baseIntensity);
      // Grain power, including the envelope's mean, is A²·(1 + 2·rate·tau):
      // hold it at the base density so gusts and the director change texture only.
      this.grains.configure(
        rate,
        tau,
        this.rainMul *
          PATTER_TRIM *
          level *
          brightGain *
          Math.sqrt((2 * (1 + 2 * base)) / (rate * tau * (1 + 2 * rate * tau))),
      );
    }
    if (this.dirty || cutoff !== this.cutoff) {
      this.mid.updateCutoff(cutoff);
      this.side.updateCutoff(cutoff);
    }
    const stereo = this.rich
      ? Math.max(0, Math.min(1, (distance - 0.4) / 0.35))
      : 0;
    this.wetShaped = stereo > 0.01;
    if (this.wetShaped) {
      this.wetHigh.configure(
        "highshelf",
        this.rate,
        1300,
        undefined,
        3.5 * stereo,
      );
    }
    this.mid.updateFar(octaves, baseOctaves, stereo);
    this.side.updateFar(octaves, baseOctaves, stereo);
    if (!this.solo || this.solo === "wind") {
      if (octaves > 0) {
        if (this.dirty || cutoff !== this.cutoff)
          this.windAir.configure("lowpass", this.rate, cutoff);
        this.windTilt.configure(this.rate, tiltCorner(octaves));
        for (let i = 0; i < BLOCK; i++)
          this.windBuffer[i] =
            this.windTilt.next(this.windAir.next(this.windBuffer[i])) *
            this.farTrim;
      } else if (this.farTrim !== 1) {
        // A director offset can bring the live distance inside 100 m while the base
        // distance stays far: keep the base-distance level, skip the filtering.
        for (let i = 0; i < BLOCK; i++) this.windBuffer[i] *= this.farTrim;
      }
    }
    if (this.dirty || tone !== this.tone) {
      this.mid.updateTone(tone);
      this.side.updateTone(tone);
    }

    const gain =
      this.rainMul *
      ((BED_TRIM * level * brightGain * this.farTrim) / geometricLoss);
    const spread = width * (1 - 0.4 * distance * (this.rich ? 1 - stereo : 1));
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
    this.baseDistance = baseDistance;
    this.level = level;
    this.brightGain = brightGain;
    this.width = width;
    this.tone = tone;
    this.cutoff = cutoff;
    this.dirty = false;
    const fireMul = this.fireGain.step() * pair;
    const presence = this.firePresence.step();
    const fire = this.fire;
    this.windowOpen = 0;
    if (fire !== null) {
      if (fireMul > 0) {
        const ctx = this.fireContext;
        ctx.frame = this.frame;
        ctx.timeSec = t;
        ctx.windGust = this.wind.gust;
        ctx.windSpeed = this.wind.baseSpeed;
        ctx.rainPresent = this.rainPresent;
        ctx.rainLevel = this.solo ? 0 : Math.min(1, gain / BED_TRIM);
        ctx.layerGain = fireMul;
        fire.block(ctx);
        if (this.listener === "indoors")
          this.windowOpen = presence * fire.drive.p.room.windowOpen;
      } else if (!this.firePresent) this.fire = null;
    }
    if (this.solo === "wind") return;
    if (this.rainMul) this.prepareRain();
    else if (fire !== null && fireMul > 0) {
      this.bedGain = 0;
      this.dryMid.set(fire.fireMid);
      this.drySide.set(fire.fireSide);
      for (let i = 0; i < BLOCK; i++)
        this.ambienceSend[i] =
          this.windBuffer[i] * this.rainSend + fire.fireSend[i];
    } else {
      this.bedGain = 0;
      this.dryMid.fill(0);
      this.drySide.fill(0);
      for (let i = 0; i < BLOCK; i++)
        this.ambienceSend[i] = this.windBuffer[i] * this.rainSend;
    }
    const fireAudible = fire !== null && fireMul > 0;
    if (fireAudible || this.fireHeadroomMix > 0) {
      const mix = approach(
        this.fireHeadroomMix,
        fireAudible ? 1 : 0,
        fireAudible ? 0.02 : 0.004,
      );
      this.fireHeadroomMix = mix < 1e-4 ? 0 : mix;
      this.headroom += (FIRE_HEADROOM - this.headroom) * this.fireHeadroomMix;
    }
    if (this.rainMul && fire !== null && fireMul > 0) {
      for (let i = 0; i < BLOCK; i++) {
        this.dryMid[i] += fire.fireMid[i];
        this.drySide[i] += fire.fireSide[i];
        this.ambienceSend[i] += fire.fireSend[i];
      }
    }
  }

  private prepareRain(): void {
    const dropGain = this.dropGain * this.rainMul;
    let bedGain = this.bedGain,
      sideGain = this.sideGain;
    for (let i = 0; i < BLOCK; i++) {
      const grain = this.grains.next();
      bedGain += this.bedStep;
      sideGain += this.sideStep;
      const gain = this.solo ? 0 : bedGain;
      const patter = this.solo ? 0 : grain;
      const mid = this.mid.next(gain, patter);
      const side = this.side.next(
        gain * sideGain,
        patter * sideGain,
        -this.mid.bed * this.wind.bedPan,
      );
      let exterior = this.envMid.rain(
        mid + this.mid.contact * this.localPatter,
      );
      let exteriorSide = this.envSide.rain(
        side + this.side.contact * this.localPatter,
      );
      if (this.windowOpen > 0) {
        exterior += this.windowOpen * (mid * 0.6309573445 - exterior);
        exteriorSide += this.windowOpen * (side * 0.6309573445 - exteriorSide);
      }
      const left = this.drops.left[i] * dropGain,
        right = this.drops.right[i] * dropGain;
      this.dryMid[i] = exterior + (left + right) * 0.5;
      this.drySide[i] = exteriorSide + (left - right) * 0.5;
      this.ambienceSend[i] =
        (this.dryMid[i] +
          exterior * (this.reflectionGain - 1) +
          this.windBuffer[i]) *
        this.rainSend;
    }
    this.bedGain = bedGain;
    this.sideGain = sideGain;
  }

  private updateNextCandidate(): void {
    const candidate = this.timeline?.peek();
    this.nextCandidateFrame = candidate
      ? Math.round((candidate.t - this.startSec) * this.rate)
      : Infinity;
  }

  private dispatchCandidates(): void {
    const timeline = this.timeline;
    if (!timeline) return;
    let candidate = timeline.peek();
    while (candidate && this.nextCandidateFrame <= this.frame) {
      if (candidate.type === "lightning")
        this.offerStrike(candidate, candidate.t - this.startSec);
      else
        this.wind.offer(
          candidate,
          this.nextCandidateFrame,
          timeline.curve("intensity", candidate.t),
        );
      timeline.advance();
      this.updateNextCandidate();
      candidate = timeline.peek();
    }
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
      if (this.nextCandidateFrame <= this.frame) this.dispatchCandidates();
      const count = Math.min(
        frames - offset,
        BLOCK - position,
        this.nextCandidateFrame - this.frame,
      );
      const end = offset + count;
      const { headroom, stormGain } = this;
      if (this.solo === "wind") {
        for (let i = position; offset < end; offset++, i++) {
          left[offset] = right[offset] = limit(
            this.mid.master(this.windBuffer[i]),
            headroom,
          );
        }
      } else if (this.fire && !this.rainMul && !this.solo) {
        const { reverb, wet, width, wetShaped } = this;
        for (let n = position; offset < end; offset++, n++) {
          reverb.next(wet * this.ambienceSend[n]);
          const mid = this.mid.master(
            this.dryMid[n] + this.windBuffer[n] + reverb.mid,
          );
          const side = this.side.master(
            this.drySide[n] +
              (wetShaped ? this.wetHigh.next(reverb.side) : reverb.side) *
                width,
          );
          left[offset] = limit(mid + side, headroom);
          right[offset] = limit(mid - side, headroom);
        }
      } else {
        if (this.rainMul)
          this.thunder.render(
            this.frame,
            position,
            count,
            this.envMid.crackGain,
          );
        for (let n = position; offset < end; offset++, n++) {
          const thunderMid = !this.rainMul
            ? 0
            : this.envMid.thunder(
                (this.thunder.left[n] + this.thunder.right[n]) * 0.5,
              ) * stormGain;
          const thunderSide = !this.rainMul
            ? 0
            : this.envSide.thunder(
                (this.thunder.left[n] - this.thunder.right[n]) * 0.5,
              ) * stormGain;
          this.reverb.next(
            this.solo
              ? 0
              : this.wet *
                  (this.ambienceSend[n] + thunderMid * this.thunderSend),
          );
          const mid = this.mid.master(
            this.dryMid[n] + thunderMid + this.windBuffer[n] + this.reverb.mid,
          );
          const side = this.side.master(
            this.drySide[n] +
              thunderSide +
              (this.wetShaped
                ? this.wetHigh.next(this.reverb.side)
                : this.reverb.side) *
                this.width,
          );
          left[offset] = limit(mid + side, headroom);
          right[offset] = limit(mid - side, headroom);
        }
      }
      this.frame += count;
    }
  }

  pushTimeline(chunk: TimelineChunk): void {
    this.timeline ??= new Timeline(this.seed);
    this.timeline.push(chunk, this.startSec + this.timeSec);
    this.updateNextCandidate();
  }
  dropTimelineAfter(tSec: number): void {
    this.timeline?.dropAfter(tSec);
    this.updateNextCandidate();
  }
  setQuietWindows(windows: [number, number][]): void {
    this.quietWindows = windows.map(([start, end]) => [start, end]);
  }
  drainEvents(out: EngineEvent[]): number {
    const pending = this.pastThunder.length;
    for (const event of this.pastThunder) out.push(event);
    this.pastThunder.length = 0;
    return (
      pending + this.events.drain(out, this.frame) + this.thunder.drain(out)
    );
  }
}
