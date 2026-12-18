// Fixed transient voices with oldest-onset stealing and stereo release tails.
import { cos, exp2, LN2, pow, sin } from "../dsp/math";
import { Rng } from "../dsp/rng";
import type { FireBuses, FireDrive, Quality } from "./drive";
import { SPECIES } from "./species";
import { FIRE_EVENT_TRIM, FIRE_THUMP_TRIM } from "./trims";

export const KINDS = ["tick", "pop", "sizzle", "thump"] as const;
// Binomial anti-alias pulse for the tick's band-pass resonator.
const pulse = new Float64Array(17);
pulse[0] = 1;
for (let n = 1; n < pulse.length; n++)
  for (let i = n; i >= 0; i--)
    pulse[i] = 0.5 * (pulse[i] + (i ? pulse[i - 1] : 0));
const excitation = new Float64Array(pulse.length + 2);
for (let i = 0; i < excitation.length; i++)
  excitation[i] = (pulse[i] ?? 0) - (pulse[i - 2] ?? 0);

class Voice {
  age = 0;
  length = 0;
  type = 0;
  amp = 0;
  pan = 0;
  started = 0;
  pole = 0;
  feedback = 0;
  input = 0;
  y1 = 0;
  y2 = 0;
  noise1 = 0;
  noise2 = 0;
  // Second-order oscillators advance each mode with two multiplies per sample.
  modes = new Float64Array(3);
  last = new Float64Array(3);
  coeff = new Float64Array(3);
  decay = 0;
  envelope = 1;
  delay: Float64Array;
  itd = 0;
  delayed = 0;
  tailL: Float64Array;
  tailR: Float64Array;
  tail = 0;
  rng = new Rng(0);
  constructor(private rate: number) {
    this.delay = new Float64Array(Math.ceil(0.0003 * rate) + 1);
    this.tailL = new Float64Array(Math.ceil(0.005 * rate));
    this.tailR = this.tailL.slice();
  }
  start(
    type: number,
    amp: number,
    pan: number,
    u: number,
    d: FireDrive,
    frame: number,
    quality: Quality,
  ) {
    const { fuel } = d.p,
      s = SPECIES[fuel.species];
    this.type = type;
    this.started = frame;
    this.amp = type === 3 ? (FIRE_THUMP_TRIM / FIRE_EVENT_TRIM) * amp : amp;
    this.pan = pan;
    this.age = 0;
    this.rng.reset(Math.floor(u * 4294967296));
    const bright =
      (s.low + (s.high - s.low) * u) *
      pow(14 / fuel.logSize, 0.3) *
      (0.72 + 0.5 * fuel.resin) *
      (1 - 0.48 * fuel.moisture);
    const hz =
      type === 2 ? 3000 + 6000 * u : Math.max(1000, Math.min(6000, bright));
    const w = 2 * Math.PI * Math.min(hz / this.rate, 0.42),
      alpha = sin(w) / (2 * (1 + 3 * u));
    this.pole = (2 * cos(w)) / (1 + alpha);
    this.feedback = (alpha - 1) / (1 + alpha);
    this.input = alpha / (1 + alpha);
    this.y1 = this.y2 = this.noise1 = this.noise2 = 0;
    const duration =
      type === 0
        ? 0.001 + 0.003 * u
        : type === 1
          ? 0.005 + 0.035 * (0.6 * u + 0.4 * fuel.moisture)
          : type === 2
            ? 0.02 + 0.28 * u
            : 0.08 + 0.22 * u;
    this.length = Math.max(1, Math.floor(duration * this.rate));
    const tau =
      type === 1
        ? Math.max(
            0.005,
            Math.min(
              0.02,
              (0.008 + 0.006 * fuel.moisture) * exp2(0.45 * this.rng.normal()),
            ),
          )
        : duration * 0.22;
    this.decay = exp2(-1 / (LN2 * tau * this.rate));
    this.envelope = 1;
    if (type === 1 || type === 3) {
      const fundamental =
        type === 3 ? 40 + 110 * u : Math.min(bright * 0.7, this.rate * 0.11);
      for (let m = 0; m < (type === 3 ? 1 : 3); m++) {
        const w =
          (2 * Math.PI * fundamental * (m === 0 ? 1 : m === 1 ? 2.3 : 4.1)) /
          this.rate;
        this.coeff[m] = 2 * cos(w);
        this.modes[m] = 0;
        this.last[m] =
          -sin(w) * (type === 3 ? 1 : m === 0 ? 0.55 : m === 1 ? 0.28 : 0.17);
      }
    }
    this.itd =
      type === 1 && quality === 2
        ? Math.floor(Math.abs(pan) * 0.0003 * this.rate)
        : 0;
    this.delay.fill(0);
    this.delayed = 0;
  }
  sizzle() {
    const white = 2 * this.rng.uniform() - 1;
    const y =
      this.input * (white - this.noise2) +
      this.pole * this.y1 +
      this.feedback * this.y2 +
      1e-20 -
      1e-20;
    this.noise2 = this.noise1;
    this.noise1 = white;
    this.y2 = this.y1;
    this.y1 = y;
    const i = this.age++;
    const out =
      y *
      this.envelope *
      this.amp *
      Math.min(1, i / (this.rate * 0.004), (this.length - i) / 64);
    this.envelope *= this.decay;
    return out;
  }
  sample() {
    if (this.type === 2 && this.age < this.length) return this.sizzle();
    const i = this.age++;
    if (i >= this.length) return 0;
    let x = 0;
    if (this.type !== 3) {
      const impulse = i < excitation.length ? excitation[i] : 0;
      x =
        this.input * impulse +
        this.pole * this.y1 +
        this.feedback * this.y2 +
        1e-20 -
        1e-20;
      this.y2 = this.y1;
      this.y1 = x;
      x *= 9;
    }
    if (this.type === 1 || this.type === 3) {
      let modal = 0;
      for (let m = 0; m < (this.type === 3 ? 1 : 3); m++) {
        const current = this.modes[m];
        this.modes[m] = this.coeff[m] * current - this.last[m] + 1e-20 - 1e-20;
        this.last[m] = current;
        modal += current;
      }
      x += this.envelope * modal;
    }
    this.envelope *= this.decay;
    return (
      x *
      this.amp *
      Math.min(1, (this.length - i) / Math.min(this.length * 0.2, 64))
    );
  }
  // Keep the three pop oscillators in registers between onsets.
  renderPop(from: number, to: number, gain: Float64Array, bus: FireBuses) {
    const { mid, side } = bus.events;
    const c0 = this.coeff[0],
      c1 = this.coeff[1],
      c2 = this.coeff[2];
    let m0 = this.modes[0],
      m1 = this.modes[1],
      m2 = this.modes[2];
    let p0 = this.last[0],
      p1 = this.last[1],
      p2 = this.last[2];
    let y1 = this.y1,
      y2 = this.y2,
      envelope = this.envelope;
    let age = this.age;
    const fade = Math.min(this.length * 0.2, 64);
    for (let i = from; i < to; i++, age++) {
      const impulse = age < excitation.length ? excitation[age] : 0;
      const y =
        this.input * impulse +
        this.pole * y1 +
        this.feedback * y2 +
        1e-20 -
        1e-20;
      const x =
        (9 * y + envelope * (m0 + m1 + m2)) *
        this.amp *
        Math.min(1, (this.length - age) / fade);
      const n0 = c0 * m0 - p0 + 1e-20 - 1e-20;
      const n1 = c1 * m1 - p1 + 1e-20 - 1e-20;
      const n2 = c2 * m2 - p2 + 1e-20 - 1e-20;
      p0 = m0;
      m0 = n0;
      p1 = m1;
      m1 = n1;
      p2 = m2;
      m2 = n2;
      y2 = y1;
      y1 = y;
      envelope *= this.decay;
      const left = x * (1 - this.pan),
        right = x * (1 + this.pan);
      const level = 0.5 * gain[i] * FIRE_EVENT_TRIM;
      mid[i] += (left + right) * level;
      side[i] += (left - right) * level;
    }
    this.age = age;
    this.envelope = envelope;
    this.y1 = y1;
    this.y2 = y2;
    this.modes[0] = m0;
    this.last[0] = p0;
    this.modes[1] = m1;
    this.last[1] = p1;
    this.modes[2] = m2;
    this.last[2] = p2;
  }
  stereoSample() {
    const x = this.sample();
    this.delayed = this.itd ? this.delay[this.age % this.itd] : x;
    if (this.itd) this.delay[this.age % this.itd] = x;
    return x;
  }
  steal() {
    for (let i = 0; i < this.tailL.length; i++) {
      const x = this.stereoSample(),
        fade = 1 - i / this.tailL.length;
      const old = this.tailL.length - this.tail + i;
      this.tailL[i] =
        ((this.pan > 0 ? this.delayed : x) * (1 - this.pan) +
          (this.tail > i ? this.tailL[old] : 0)) *
        fade;
      this.tailR[i] =
        ((this.pan < 0 ? this.delayed : x) * (1 + this.pan) +
          (this.tail > i ? this.tailR[old] : 0)) *
        fade;
    }
    this.tail = this.tailL.length;
  }
}
export class VoicePool {
  private voices: Voice[];
  active = 0;
  maxActive = 0;
  constructor(
    rate: number,
    private quality: Quality,
  ) {
    this.voices = Array.from({ length: 6 << quality }, () => new Voice(rate));
  }
  reset() {
    this.active = 0;
  }
  start(
    type: number,
    amp: number,
    pan: number,
    u: number,
    d: FireDrive,
    frame: number,
  ) {
    let v: Voice;
    if (this.active === this.voices.length) {
      v = this.voices[0];
      for (let i = 1; i < this.active; i++)
        if (this.voices[i].started < v.started) v = this.voices[i];
      v.steal();
    } else {
      v = this.voices[this.active++];
      v.tail = 0;
    }
    v.start(type, amp, pan, u, d, frame, this.quality);
    this.maxActive = Math.max(this.active, this.maxActive);
  }
  render(from: number, to: number, gain: Float64Array, bus: FireBuses) {
    for (let j = this.active - 1; j >= 0; j--) {
      const v = this.voices[j];
      const end = Math.min(
        to,
        from + Math.max(v.length - v.age + v.itd, v.tail),
      );
      if (v.type === 1 && !v.itd && !v.tail) {
        v.renderPop(from, end, gain, bus);
      } else if (v.type === 2 && !v.tail) {
        for (let i = from; i < end; i++) {
          const x = v.sizzle() * gain[i] * FIRE_EVENT_TRIM;
          bus.events.mid[i] += x;
          bus.events.side[i] -= x * v.pan;
        }
      } else
        for (let i = from; i < end; i++) {
          const x = v.stereoSample();
          let l = (v.pan > 0 ? v.delayed : x) * (1 - v.pan),
            r = (v.pan < 0 ? v.delayed : x) * (1 + v.pan);
          if (v.tail) {
            const k = v.tailL.length - v.tail--;
            l += v.tailL[k];
            r += v.tailR[k];
          }
          const level = 0.5 * gain[i] * FIRE_EVENT_TRIM;
          bus.events.mid[i] += (l + r) * level;
          bus.events.side[i] += (l - r) * level;
        }
      if (v.age >= v.length + v.itd && !v.tail) {
        this.voices[j] = this.voices[--this.active];
        this.voices[this.active] = v;
      }
    }
  }
}
