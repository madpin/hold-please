// Fixed-capacity close-drop scheduling, wetness and stereo mix.
import type { Scene } from "../../../scene/src/index";
import { exp2, LN2 } from "../dsp/math";
import { hash, Rng } from "../dsp/rng";
import type { EventRing } from "../events";
import { Gutter } from "./gutter";
import { ModalBank, modalSurfaces } from "./modal";
import {
  Asphalt,
  arrivalRate,
  diameter,
  dropEnergy,
  Ground,
  GutterSurface,
  lambda,
  Plants,
  type Solo,
  SurfaceMix,
  surfaces,
  Window,
} from "./physics";
import { DropVoice } from "./voice";

type Patch = {
  rain?: Partial<Scene["rain"]>;
  surfaces?: Partial<Scene["surfaces"]>;
  env?: Partial<Scene["env"]>;
  wind?: Partial<Scene["wind"]>;
};

export function canopyStep(w: number, hits: number, seconds: number) {
  const fill = hits / 400,
    k = fill + 1 / 30;
  return w + (fill / k - w) * (1 - exp2((-seconds * k) / LN2));
}

export class DropBus {
  readonly mix = new SurfaceMix();
  readonly left = new Float64Array(128);
  readonly right = new Float64Array(128);
  private readonly banks: ModalBank[];
  private readonly gutter: Gutter;
  private temperature = 15;
  private readonly gutterHits = new Uint8Array(128);
  private readonly visualFrames = new Float64Array(30).fill(-Infinity);
  private visualIndex = 0;
  private readonly pool: DropVoice[];
  private readonly schedule: Rng;
  private readonly marks: Rng;
  private readonly canopy: Rng;
  private wait: number;
  private dripWait: number;
  private readonly delayed = new Float64Array(32);
  private readonly diameters = new Float64Array(32);
  private readonly depths = new Uint8Array(32);
  private queued = 0;
  private parentDiameter = 0;
  private parentDepth = 0;
  private live = 0;
  private voiceLimit = 0;
  primaryCount = 0;
  peakVoices = 0;
  wet = 0;
  leafWet = 0;
  private hadAsphalt = false;
  private size = 1;
  private close = 0.5;
  private wind = 0;
  private targetSize = 1;
  private targetClose = 0.5;
  private targetWind = 0;

  constructor(
    private rate: number,
    seed: number,
    quality: number,
    readonly solo?: Solo,
    private readonly events?: EventRing,
  ) {
    this.schedule = new Rng(hash(seed, 3, 0));
    this.marks = new Rng(hash(seed, 3, 1));
    this.canopy = new Rng(hash(seed, 3, 2));
    this.wait = this.schedule.exponential(1);
    this.dripWait = quality === 2 ? this.canopy.exponential(1) : Infinity;
    this.pool = Array.from(
      { length: quality * 32 },
      (_, i) => new DropVoice(rate, new Rng(hash(seed, 4, i))),
    );
    this.banks = modalSurfaces.map((name) => new ModalBank(name, rate, seed));
    this.gutter = new Gutter(rate, seed);
    this.configure({});
  }

  configure(patch: Patch) {
    for (let i = 0; i < surfaces.length; i++) {
      const name = surfaces[i],
        w = patch.surfaces?.[name];
      if (this.solo) this.mix.targets[i] = Number(this.solo === name);
      else if (w !== undefined && Number.isFinite(w)) this.mix.targets[i] = w;
    }
    const listener = patch.env?.listener;
    if (listener && !this.solo) {
      const { floors, multipliers } = this.mix;
      floors.fill(0);
      multipliers.fill(1);
      switch (listener) {
        case "porch":
          floors[surfaces.indexOf("wood")] = floors[GutterSurface] = 0.2;
          multipliers[surfaces.indexOf("wood")] = multipliers[GutterSurface] =
            2;
          break;
        case "indoors":
          floors[Window] = 0.5;
          multipliers.fill(0.3);
          multipliers[Window] = 1.6;
          multipliers[surfaces.indexOf("metal")] = 1.2;
          break;
        case "car":
          floors[Window] = 0.4;
          multipliers[surfaces.indexOf("metal")] = 1.5;
          break;
        case "tent":
          floors[surfaces.indexOf("canvas")] = 0.5;
          multipliers.fill(0.2);
          multipliers[surfaces.indexOf("canvas")] = 2;
          break;
      }
    }
    const temperature = patch.env?.temperature;
    if (temperature !== undefined && Number.isFinite(temperature))
      this.temperature = temperature;
    const size = patch.rain?.dropSize,
      close = patch.rain?.closeness,
      wind = patch.wind?.direction;
    if (size !== undefined && Number.isFinite(size)) this.targetSize = size;
    if (close !== undefined && Number.isFinite(close)) this.targetClose = close;
    if (wind !== undefined && Number.isFinite(wind)) this.targetWind = wind;
  }

  private visualHit(frame: number, pan: number) {
    if (
      this.events &&
      frame - this.visualFrames[this.visualIndex] >= this.rate
    ) {
      this.events.emit("glassHit", frame, pan);
      this.visualFrames[this.visualIndex] = frame;
      this.visualIndex = (this.visualIndex + 1) % this.visualFrames.length;
    }
  }

  private spawn(
    surface: number,
    d: number,
    depth: number,
    width: number,
    frame: number,
    offset: number,
  ) {
    if (surface === GutterSurface) return;
    if (surface >= Window) {
      if (this.mix.weights[surface] <= 0.02) return;
    } else if (this.live >= this.voiceLimit) return;
    if (surface === Plants && depth < 2) {
      this.parentDiameter = d;
      this.parentDepth = depth;
    }
    const pan =
      width *
      Math.max(-1, Math.min(1, 2 * this.marks.uniform() - 1 + this.wind));
    this.visualHit(frame, pan);
    const gain =
      surface === Ground ? 1 : this.mix.weights[surface] / this.mix.norm;
    if (surface >= Window) {
      this.banks[surface - Window].hit(offset, d, gain, pan);
      return;
    }
    this.pool[this.live++].start(surface, d, gain, pan, this.wet);
    this.peakVoices = Math.max(this.peakVoices, this.live);
  }

  /** Relative power of the close drops at an intensity and distance. */
  power(i: number, distance: number) {
    return (
      Math.max(1e-3, arrivalRate(i, 1, distance)) *
      dropEnergy(lambda(i, this.size))
    );
  }

  block(
    frame: number,
    i: number,
    distance: number,
    width: number,
    alpha: number,
  ) {
    if (frame === 0) alpha = 1;
    this.mix.update(alpha);
    this.size += alpha * (this.targetSize - this.size);
    this.close += alpha * (this.targetClose - this.close);
    this.wind += alpha * (this.targetWind - this.wind);
    if (this.pool.length === 0) return;
    const gutterWeight = this.mix.weights[GutterSurface];
    const gutterActive = gutterWeight > 0.02;
    this.voiceLimit = this.pool.length - (gutterActive ? Gutter.capacity : 0);
    this.left.fill(0);
    this.right.fill(0);
    if (gutterActive) this.gutterHits.fill(0);
    this.gutter.block(
      this.left,
      this.right,
      i,
      gutterWeight,
      gutterWeight / this.mix.norm,
      this.temperature,
      Math.min(Gutter.capacity, this.pool.length - this.live),
      this.gutterHits,
    );
    const target = Math.min(1, 2 * i);
    if (frame === 0 || (!this.hadAsphalt && this.mix.targets[Asphalt] > 0))
      this.wet = 0.7 * target;
    else
      this.wet +=
        (target - this.wet) *
        (1 - exp2(-128 / (this.rate * LN2 * (target > this.wet ? 60 : 300))));
    this.hadAsphalt = this.mix.targets[Asphalt] > 0;
    const rate = arrivalRate(i, this.close, distance);
    const leafRate =
      this.mix.total < 0.02
        ? 0
        : (rate * this.mix.weights[Plants]) / this.mix.total;
    this.leafWet = canopyStep(this.leafWet, leafRate, 128 / this.rate);
    this.dripWait -= (0.3 * this.leafWet * 128) / this.rate;
    if (this.dripWait <= 0) {
      this.dripWait += this.canopy.exponential(1);
      if (this.parentDiameter && this.queued < this.delayed.length) {
        const q = this.queued++;
        this.delayed[q] =
          frame + Math.round((0.05 + 0.75 * this.canopy.uniform()) * this.rate);
        this.diameters[q] =
          this.parentDiameter * (1.5 + 0.5 * this.canopy.uniform());
        this.depths[q] = this.parentDepth + 1;
        this.parentDiameter = 0;
      }
    }
    const slope = lambda(i, this.size);
    for (let n = 0; n < 128; n++) {
      if (gutterActive && this.gutterHits[n]) this.visualHit(frame + n, 0);
      for (let q = this.queued - 1; q >= 0; q--) {
        if (this.delayed[q] > frame + n) continue;
        const leaf = this.canopy.uniform() < 0.5;
        this.spawn(
          leaf ? Plants : Ground,
          this.diameters[q],
          this.depths[q],
          width,
          frame + n,
          n,
        );
        this.delayed[q] = this.delayed[--this.queued];
        this.diameters[q] = this.diameters[this.queued];
        this.depths[q] = this.depths[this.queued];
      }
      this.wait -= rate / this.rate;
      while (this.wait <= 0) {
        this.wait += this.schedule.exponential(1);
        this.primaryCount++;
        this.spawn(
          this.mix.pick(this.marks.uniform()),
          diameter(slope, this.marks.uniform()),
          0,
          width,
          frame + n,
          n,
        );
      }
      let l = 0,
        r = 0;
      for (let j = this.live - 1; j >= 0; j--) {
        const voice = this.pool[j],
          sample = voice.next();
        l += sample * voice.left;
        r += sample * voice.right;
        if (!voice.remaining) {
          this.pool[j] = this.pool[--this.live];
          this.pool[this.live] = voice;
        }
      }
      this.left[n] += l;
      this.right[n] += r;
    }
    for (let b = 0; b < this.banks.length; b++) {
      const weight = this.mix.weights[Window + b];
      this.banks[b].render(
        this.left,
        this.right,
        weight,
        weight / this.mix.norm,
        i,
      );
    }
  }
}
