// Diffused, modulated stereo feedback delay network and acoustic space settings.
import type { Scene } from "../../scene/src/index";
import { exp2, LN2, sin } from "./dsp/math";

export type RoomSpace =
  | Exclude<Scene["env"]["space"], "auto">
  | "cabin"
  | "hall";

export const SPACES = {
  field: { rt60: 0.4, hfRatio: 0.3, preMs: 12, size: 0.85 },
  street: { rt60: 1.2, hfRatio: 0.6, preMs: 35, size: 1.5 },
  forest: { rt60: 0.8, hfRatio: 0.3, preMs: 20, size: 1.2 },
  room: { rt60: 0.6, hfRatio: 0.6, preMs: 8, size: 1 },
  car: { rt60: 0.15, hfRatio: 0.3, preMs: 3, size: 0.3 },
  cabin: { rt60: 0.35, hfRatio: 0.32, preMs: 6, size: 0.75 },
  hall: { rt60: 2.2, hfRatio: 0.82, preMs: 30, size: 1.5 },
  none: { rt60: 0.1, hfRatio: 0.3, preMs: 0, size: 0.22 },
} satisfies Record<RoomSpace, unknown>;

// Delay lengths in samples at 48 kHz and size 1. Tier 1 takes every other line
// and adds an allpass inside each loop to make up the echo density of eight lines.
const LINE_LENGTHS = [1123, 1327, 1543, 1777, 1999, 2297, 2711, 3089];
const LOOP_ALLPASS = [211, 317, 431, 557];
const DIFFUSER = [113, 167, 241, 359];
const DIFFUSER_GAIN = [0.7, 0.7, 0.6, 0.6];
const LOOP_GAIN = 0.65;
// Read-position wobble per line: peak-to-peak depth in samples at 48 kHz, rates in Hz.
// It spans more than half a period at 1 kHz, so echo lags smear across the band above 300 Hz.
const MOD_DEPTH = 80;
const MOD_HZ = [0.11, 0.37, 0.17, 0.47, 0.23, 0.53, 0.29, 0.43];
// The diffused onset stays quiet: a strong copy of the send reads as a flutter echo.
const EARLY_GAIN = 0.3;
const TAIL_GAIN = 4.9;
const SIDE_GAIN = 3.5;
const SLAP_GAIN = 0.12589254117941673;
const LOG2_M60 = -9.965784284662087;
const TAU = 6.283185307179586;
const MAX_SIZE = 1.5;
// Adding and removing this constant flushes values below ~1e-34 to zero.
const FLUSH = 1e-18;

export class Reverb {
  mid = 0;
  side = 0;
  readonly lines: number;
  private readonly input: Float32Array;
  private readonly delays: Float32Array;
  private readonly allpasses: Float32Array;
  private readonly mask: number;
  private readonly lineMask: number;
  private readonly apMask: number;
  private readonly wrap: number;
  private readonly slapDelay: number;
  private readonly norm: number;
  private readonly alpha: number;
  private readonly cutoffAlpha: number;
  // Taps: lines, loop allpasses (tier 1), diffusers.
  private readonly loops: number;
  private readonly taps: number;
  private readonly base: Float64Array;
  private readonly tap: Float64Array;
  private readonly readTap: Float64Array;
  private readonly step: Float64Array;
  private readonly targetTap: Int32Array;
  private readonly modHz: Float64Array;
  private readonly phase: Float64Array;
  private readonly state = new Float64Array(8);
  private readonly feedback = new Float64Array(8);
  private readonly pole = new Float64Array(8);
  private readPre = 0;
  private preStep = 0;
  private position = 0;
  private space: RoomSpace = "field";
  private settling = true;
  private moving = true;
  private started = false;
  private pre = 0;
  private slap = 0;
  private wet = 1;

  constructor(
    private readonly rate: number,
    quality: 0 | 1 | 2 = 2,
  ) {
    const n = quality * 4;
    this.lines = n;
    this.norm = n > 0 ? 1 / Math.sqrt(n) : 0;
    const scale = rate / 48000;
    const pick = (_: number, i: number) => n === 8 || i % 2 === 0;
    const lines = LINE_LENGTHS.filter(pick);
    const loops = n === 4 ? LOOP_ALLPASS : [];
    this.loops = loops.length;
    this.base = Float64Array.from([...lines, ...loops, ...DIFFUSER]);
    this.taps = n > 0 ? this.base.length : 0;
    this.modHz = Float64Array.from(MOD_HZ.filter(pick));
    this.phase = Float64Array.from(this.modHz, (_, i) => i * 1.7);
    this.tap = new Float64Array(this.taps);
    this.readTap = new Float64Array(this.taps);
    this.step = new Float64Array(this.taps);
    this.targetTap = new Int32Array(this.taps);
    this.slapDelay = Math.round(0.09 * rate);
    const ring = (length: number) => {
      let capacity = 1;
      while (capacity < length + 2) capacity *= 2;
      return capacity;
    };
    const inputSize = ring(this.slapDelay);
    const lineSize = ring(
      (Math.max(...LINE_LENGTHS) * MAX_SIZE + 2 * MOD_DEPTH) * scale,
    );
    const apSize = ring(
      Math.max(...LOOP_ALLPASS, ...DIFFUSER) * MAX_SIZE * scale,
    );
    this.mask = inputSize - 1;
    this.lineMask = lineSize - 1;
    this.apMask = apSize - 1;
    this.wrap = Math.max(inputSize, lineSize, apSize) - 1;
    this.input = new Float32Array(inputSize);
    this.delays = new Float32Array(lineSize * n);
    this.allpasses = new Float32Array(n > 0 ? apSize * (this.loops + 4) : 0);
    this.cutoffAlpha = 1 - exp2(-128 / (0.3 * rate * LN2));
    this.alpha = 1 - exp2(-128 / (0.08 * rate * LN2));
    this.setSpace("field");
  }

  setSpace(space: RoomSpace): void {
    if (this.started && space === this.space) return;
    this.space = space;
    this.settling = true;
  }

  block(): void {
    const n = this.lines;
    if (!n) return;
    const depth = (MOD_DEPTH / 2) * (this.rate / 48000);
    for (let i = 0; i < n; i++) {
      this.phase[i] += (TAU * 128 * this.modHz[i]) / this.rate;
      if (this.phase[i] > TAU) this.phase[i] -= TAU;
    }
    if (this.settling) this.settle();
    for (let i = 0; i < this.taps; i++) {
      const target =
        i < n ? this.tap[i] + depth * (1 + sin(this.phase[i])) : this.tap[i];
      if (!this.started || (i >= n && !this.moving)) this.readTap[i] = target;
      this.step[i] = (target - this.readTap[i]) / 128;
    }
    this.started = true;
  }

  private settle(): void {
    let dampingSettled = true;
    const n = this.lines;
    const spec = SPACES[this.space];
    const size = spec.size * (this.rate / 48000);
    const a = this.started ? this.alpha : 1;
    const pre = Math.round((spec.preMs / 1000) * this.rate);
    this.readPre = this.started ? this.pre : pre;
    this.pre += a * (pre - this.pre);
    this.preStep = (this.pre - this.readPre) / 128;
    const wet = this.space === "none" ? 0.3 : 1;
    const slap = this.space === "street" ? SLAP_GAIN : 0;
    this.wet += a * (wet - this.wet);
    this.slap += a * (slap - this.slap);
    let moving = Math.abs(pre - this.pre) > 0.001;
    for (let i = 0; i < this.taps; i++) {
      const target = Math.max(1, Math.round(this.base[i] * size));
      this.targetTap[i] = target;
      this.tap[i] += a * (target - this.tap[i]);
      if (Math.abs(target - this.tap[i]) < 0.001) this.tap[i] = target;
      else moving = true;
    }
    // The damping shortens broadband T30 relative to the DC decay; four lines decay slower.
    const dcTime =
      spec.rt60 * (spec.hfRatio < 0.5 ? 1.18 : 1.1) * (n === 4 ? 0.95 : 1);
    for (let i = 0; i < n; i++) {
      const loop = this.tap[i] + (this.loops ? this.tap[n + i] : 0);
      const roundTrip = (LOG2_M60 * loop) / (this.rate * dcTime);
      const gain = exp2(roundTrip);
      const hf = exp2(roundTrip * (1 / spec.hfRatio - 1));
      this.feedback[i] += a * (gain * this.norm - this.feedback[i]);
      const pole = (1 - hf) / (1 + hf);
      const cutoffAlpha = this.started ? this.cutoffAlpha : 1;
      this.pole[i] += cutoffAlpha * (pole - this.pole[i]);
      if (Math.abs(pole - this.pole[i]) < 1e-8) this.pole[i] = pole;
      else dampingSettled = false;
    }
    if (!moving) {
      this.pre = pre;
      this.slap = slap;
      this.wet = wet;
    }
    this.moving = moving;
    this.settling = moving || !dampingSettled;
  }

  // Schroeder allpass on slot `k` with tap `t`; interpolated only while sizes ramp.
  private allpass(x: number, k: number, t: number, g: number): number {
    const mask = this.apMask,
      base = k * (mask + 1),
      pos = this.position & mask;
    let delayed: number;
    if (this.moving) {
      this.readTap[t] += this.step[t];
      const d = this.readTap[t];
      const whole = Math.floor(d);
      const index = (pos - whole) & mask;
      const y = this.allpasses[base + index];
      delayed =
        y + (d - whole) * (this.allpasses[base + ((index - 1) & mask)] - y);
    } else {
      delayed = this.allpasses[base + ((pos - this.targetTap[t]) & mask)];
    }
    const w = x + g * delayed + FLUSH - FLUSH;
    this.allpasses[base + pos] = w;
    return delayed - g * w;
  }

  private read(line: number): number {
    const mask = this.lineMask;
    this.readTap[line] += this.step[line];
    const tap = this.readTap[line];
    const whole = Math.floor(tap);
    const base = line * (mask + 1);
    const index = ((this.position & mask) - whole) & mask;
    const y = this.delays[base + index];
    return y + (tap - whole) * (this.delays[base + ((index - 1) & mask)] - y);
  }

  private write(line: number, mix: number, drive: number): void {
    const y = mix * this.feedback[line];
    let x = y + this.pole[line] * (this.state[line] - y) + FLUSH - FLUSH;
    this.state[line] = x;
    if (this.loops) x = this.allpass(x, line, this.lines + line, LOOP_GAIN);
    const mask = this.lineMask;
    this.delays[line * (mask + 1) + (this.position & mask)] =
      x + drive + FLUSH - FLUSH;
  }

  next(send: number): void {
    const n = this.lines;
    if (!n) return;
    const mask = this.mask,
      pos = this.position & mask;
    this.input[pos] = send;
    let x: number;
    if (this.moving) {
      this.readPre += this.preStep;
      const pre = this.readPre;
      const whole = Math.floor(pre);
      const index = (pos - whole) & mask;
      const y = this.input[index];
      x = y + (pre - whole) * (this.input[(index - 1) & mask] - y);
    } else {
      x = this.input[(pos - this.pre) & mask];
    }
    const d = n + this.loops;
    x = this.allpass(x, d - n, d, DIFFUSER_GAIN[0]);
    x = this.allpass(x, d - n + 1, d + 1, DIFFUSER_GAIN[1]);
    x = this.allpass(x, d - n + 2, d + 2, DIFFUSER_GAIN[2]);
    const early = this.allpass(x, d - n + 3, d + 3, DIFFUSER_GAIN[3]);
    const drive = early * this.norm;
    // Walsh-Hadamard feedback; rows 0 and 1 also form the mid and side tails.
    const x0 = this.read(0),
      x1 = this.read(1),
      x2 = this.read(2),
      x3 = this.read(3);
    const a = x0 + x1,
      b = x0 - x1,
      c = x2 + x3,
      e = x2 - x3;
    let mid = a + c,
      side = b + e,
      third = a - c,
      fourth = b - e;
    if (n === 8) {
      const x4 = this.read(4),
        x5 = this.read(5),
        x6 = this.read(6),
        x7 = this.read(7);
      const f = x4 + x5,
        g = x4 - x5,
        h = x6 + x7,
        k = x6 - x7;
      const e0 = f + h,
        e1 = g + k,
        e2 = f - h,
        e3 = g - k;
      this.write(4, mid - e0, -drive);
      this.write(5, side - e1, drive);
      this.write(6, third - e2, -drive);
      this.write(7, fourth - e3, -drive);
      mid += e0;
      side += e1;
      third += e2;
      fourth += e3;
    }
    this.write(0, mid, drive);
    this.write(1, side, -drive);
    this.write(2, third, drive);
    this.write(3, fourth, drive);
    this.mid =
      this.wet *
        (EARLY_GAIN * early +
          TAIL_GAIN * this.norm * mid +
          this.slap * this.input[(pos - this.slapDelay) & mask]) +
      FLUSH -
      FLUSH;
    this.side = this.wet * SIDE_GAIN * this.norm * side + FLUSH - FLUSH;
    this.position = (this.position + 1) & this.wrap;
  }
}
