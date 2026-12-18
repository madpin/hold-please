// Fixed-quantum component rendering, bus processing and fire-layer outputs.
import type { FireParams } from "../../../scene/src";
import { exp2, LN2 } from "../dsp/math";
import { hash, Rng } from "../dsp/rng";
import { fireDb, fireDiameter, HOUSINGS, woodFraction } from "./derive";
import { Distance } from "./distance";
import { createBuses, createDrive, type Quality } from "./drive";
import { FireEventRing } from "./events";
import { Housing } from "./housing";
import { FIRE_BASE } from "./ids";
import { FIRE_COMPONENTS, type FireComponentSpec } from "./registry";
import { FireTimeline } from "./timeline";
import { BLOCK, BURN_REFERENCE, RAIN_DUCK_SECONDS } from "./trims";

type Patch = { [K in keyof FireParams]?: Partial<FireParams[K]> };
export interface FireBlockContext {
  frame: number;
  timeSec: number;
  windGust: number;
  windSpeed?: number;
  rainPresent: boolean;
  rainLevel: number;
  layerGain: number;
  quality: Quality;
}
type Init = {
  rate: number;
  seed: number;
  quality: Quality;
  debugFinite?: boolean;
  ring?: FireEventRing;
  timeline?: FireTimeline;
};
function check(array: Float64Array, name: string, length = array.length) {
  for (let i = 0; i < length; i++)
    if (!Number.isFinite(array[i]))
      throw new Error(`non-finite fire output in ${name}`);
}
function bound(x: number) {
  return Math.max(-4, Math.min(4, x));
}
export class FireVoice {
  readonly fireMid = new Float64Array(BLOCK);
  readonly fireSide = new Float64Array(BLOCK);
  readonly fireSend = new Float64Array(BLOCK);
  readonly drive;
  readonly ring;
  readonly timeline;
  private readonly components;
  private readonly buses = createBuses();
  private readonly pairs = Object.values(this.buses);
  private readonly fields;
  private changed = true;
  private smoothing = false;
  private readonly rainAlpha: number;
  private readonly housing;
  private readonly distance = new Distance();
  private silent = true;
  constructor(
    init: Init,
    specs: readonly FireComponentSpec[] = FIRE_COMPONENTS,
  ) {
    const { rate, seed, quality } = init;
    const process = (
      globalThis as { process?: { env?: { HP_DEBUG_FINITE?: string } } }
    ).process;
    this.drive = createDrive(
      rate,
      seed,
      quality,
      !!init.debugFinite || process?.env?.HP_DEBUG_FINITE !== undefined,
    );
    this.ring = init.ring ?? new FireEventRing();
    this.timeline = init.timeline ?? new FireTimeline(seed);
    this.housing = new Housing(rate);
    this.rainAlpha = 1 - exp2(-BLOCK / (LN2 * rate * RAIN_DUCK_SECONDS));
    this.components = specs.map((spec) => ({
      id: spec.id,
      component: spec.create({
        rate,
        seed,
        quality,
        ring: this.ring,
        rng: (offset, index) =>
          new Rng(hash(seed, FIRE_BASE + spec.code + offset, index)),
      }),
    }));
    const target = this.drive.p;
    this.fields = Object.keys(target).flatMap((group) => {
      const g = group as keyof FireParams;
      const values = this.drive.p[g] as Record<string, number | string>;
      return Object.keys(target[g]).map((key) => ({
        group: g,
        key,
        values,
        goal: values[key],
        alpha: 1,
      }));
    });
  }
  setParams(patch: Patch, rampSec = 0.2) {
    const alpha =
      rampSec > 0
        ? 1 -
          exp2(
            -BLOCK / (LN2 * this.drive.rate * Math.max(0.08, rampSec / 6.25)),
          )
        : 1;
    for (const f of this.fields) {
      const group = patch[f.group] as
        | Record<string, number | string>
        | undefined;
      const v = group?.[f.key];
      if (
        v === undefined ||
        typeof v !== typeof f.goal ||
        (typeof v === "number" && !Number.isFinite(v))
      )
        continue;
      f.goal = v;
      f.alpha = alpha;
      if (typeof v === "string" || alpha === 1) {
        f.values[f.key] = v;
        this.changed = true;
      } else if (f.values[f.key] !== v) this.smoothing = true;
    }
  }
  private prepare(ctx: FireBlockContext) {
    const d = this.drive;
    d.frame = ctx.frame;
    d.timeSec = ctx.timeSec;
    d.windGust = ctx.windGust;
    if (ctx.windSpeed !== undefined) d.windSpeed = ctx.windSpeed;
    d.quality = ctx.quality;
    d.rain.present = ctx.rainPresent;
    const target = ctx.rainPresent
      ? Math.min(1, Math.max(0, ctx.rainLevel))
      : 0;
    d.rain.level += this.rainAlpha * (target - d.rain.level);
    if (Math.abs(target - d.rain.level) < 1e-12) d.rain.level = target;
    if (this.smoothing) {
      this.smoothing = false;
      this.changed = true;
      for (let i = 0; i < this.fields.length; i++) {
        const f = this.fields[i];
        const v = f.values[f.key];
        if (typeof v !== "number" || typeof f.goal !== "number" || v === f.goal)
          continue;
        const delta = f.goal - v;
        f.values[f.key] = Math.abs(delta) < 1e-8 ? f.goal : v + f.alpha * delta;
        this.smoothing ||= f.values[f.key] !== f.goal;
      }
    }
    if (this.changed) {
      const p = d.p,
        derived = d.d,
        h = HOUSINGS[p.fire.housing];
      const closed = p.fire.housing === "stove" ? 1 - p.stove.door : 0;
      derived.enclosure = h.enclosure + 0.4 * closed;
      derived.metal = h.metal + 0.3 * closed;
      derived.hollowHzLo = h.hollowHz?.[0] ?? 0;
      derived.hollowHzHi = h.hollowHz?.[1] ?? 0;
      derived.hasFlue = h.hasFlue;
      derived.D = fireDiameter(p.fire.size);
      derived.flickerHz = 1.5 / Math.sqrt(derived.D);
      derived.woodFraction = woodFraction(p.fuel);
      derived.distance = p.fire.distance;
      derived.distanceDb = fireDb(derived.distance);
      this.distance.configure(d);
      this.changed = false;
    }
    this.timeline.apply(d);
    d.I = Math.max(
      0,
      Math.min(1, d.p.fire.intensity * (d.curve.burn / BURN_REFERENCE)),
    );
    d.excite.count = 0;
  }
  block(ctx: FireBlockContext) {
    this.prepare(ctx);
    let active = false;
    for (let i = 0; i < this.components.length; i++) {
      const entry = this.components[i],
        c = entry.component;
      c.block(this.drive);
      if (!c.gate.active) continue;
      if (!active) {
        active = true;
        for (let j = 0; j < this.pairs.length; j++) {
          this.pairs[j].mid.fill(0);
          this.pairs[j].side.fill(0);
        }
      }
      c.gate.step();
      c.render(this.drive, this.buses);
      if (this.drive.debug) {
        for (let j = 0; j < this.pairs.length; j++) {
          check(this.pairs[j].mid, entry.id);
          check(this.pairs[j].side, entry.id);
        }
        check(this.drive.gust, entry.id);
        check(this.drive.excite.amp, entry.id, this.drive.excite.count);
      }
    }
    if (!active) {
      if (!this.silent) {
        this.fireMid.fill(0);
        this.fireSide.fill(0);
        this.fireSend.fill(0);
        this.housing.reset();
        this.distance.reset();
        this.silent = true;
      }
      return;
    }
    this.silent = false;
    const { low, bed, air, events, foley } = this.buses;
    const h = this.housing,
      d = this.distance;
    h.configure(this.drive);
    const gain = d.gain * ctx.layerGain;
    // Limit roar below 250 Hz in the room return, especially when wet exceeds dry.
    const roarSend = Math.min(d.send, 0.48 / Math.max(1, d.send));
    const lowSendCut = gain * h.bodyGain * (d.send - roarSend);
    for (let i = 0; i < BLOCK; i++) {
      const mid =
        gain *
        (h.bodyGain * low.mid[i] +
          d.filter(
            0,
            bed.mid[i] +
              foley.mid[i] +
              h.filter(0, h.airGain * air.mid[i] + events.mid[i]),
          ));
      const side =
        gain *
        d.filter(
          1,
          bed.side[i] +
            foley.side[i] +
            h.filter(1, h.airGain * air.side[i] + events.side[i]),
        );
      const send = mid * d.send - low.mid[i] * lowSendCut;
      if (this.drive.debug) {
        if (!Number.isFinite(mid)) throw new Error("non-finite fire mid bus");
        if (!Number.isFinite(side)) throw new Error("non-finite fire side bus");
        if (!Number.isFinite(send)) throw new Error("non-finite fire send bus");
      }
      this.fireMid[i] = bound(mid);
      this.fireSide[i] = bound(side);
      this.fireSend[i] = bound(send);
    }
  }
}
