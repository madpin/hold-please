// Stereo feedback delay network and acoustic space settings.
import type { Scene } from "../../scene/src/index";
import { exp2, LN2 } from "./dsp/math";

type Space = Exclude<Scene["env"]["space"], "auto">;

export const SPACES = {
  field: { rt60: 0.4, hfRatio: 0.3, preMs: 12, size: 0.85 },
  street: { rt60: 1.2, hfRatio: 0.6, preMs: 35, size: 1.5 },
  forest: { rt60: 0.8, hfRatio: 0.3, preMs: 20, size: 1.2 },
  room: { rt60: 0.6, hfRatio: 0.6, preMs: 8, size: 1 },
  car: { rt60: 0.15, hfRatio: 0.3, preMs: 3, size: 0.3 },
  none: { rt60: 0.1, hfRatio: 0.3, preMs: 0, size: 0.22 },
} satisfies Record<Space, unknown>;

const baseLengths = [727, 827, 929, 1031, 1151, 1291, 1433, 1601];
const RETURN_GAIN = 2.5;
const SLAP_GAIN = 0.12589254117941673;
const LOG2_M60 = -9.965784284662087;

export class Reverb {
  mid = 0;
  side = 0;
  readonly lines: number;
  private readonly delays: Float32Array;
  private readonly input: Float32Array;
  private readonly mask: number;
  private readonly slapDelay: number;
  private readonly norm: number;
  private readonly alpha: number;
  private readonly cutoffAlpha: number;
  private settling = true;
  private readonly mix = new Float64Array(8);
  private readonly state = new Float64Array(8);
  private readonly feedback = new Float64Array(8);
  private readonly pole = new Float64Array(8);
  private readonly tap = new Float64Array(8);
  private readonly readTap = new Float64Array(8);
  private readonly step = new Float64Array(8);
  private readPre = 0;
  private preStep = 0;
  private readonly targetTap = new Int32Array(8);
  private position = 0;
  private space: Space = "field";
  private moving = true;
  private started = false;
  private pre = 0;
  private slap = 0;
  private wet = 1;

  constructor(
    private readonly rate: number,
    quality: 0 | 1 | 2 = 2,
  ) {
    this.lines = quality * 4;
    this.norm = this.lines > 0 ? 1 / Math.sqrt(this.lines) : 0;
    this.slapDelay = Math.round(0.09 * rate);
    let capacity = 1;
    while (capacity < this.slapDelay + 2) capacity *= 2;
    this.mask = capacity - 1;
    this.input = new Float32Array(capacity);
    this.delays = new Float32Array(capacity * this.lines);
    this.cutoffAlpha = 1 - exp2(-128 / (0.3 * rate * LN2));
    this.alpha = 1 - exp2(-128 / (0.08 * rate * LN2));
    this.setSpace("field");
  }

  setSpace(space: Space): void {
    if (this.started && space === this.space) return;
    this.space = space;
    this.settling = true;
  }

  block(): void {
    if (!this.settling) return;
    let dampingSettled = true;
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
    this.moving = Math.abs(pre - this.pre) > 0.001;
    for (let i = 0; i < this.lines; i++) {
      const target = Math.max(1, Math.round(baseLengths[i] * size));
      this.targetTap[i] = target;
      this.readTap[i] = this.started ? this.tap[i] : target;
      this.tap[i] += a * (target - this.tap[i]);
      if (Math.abs(target - this.tap[i]) < 0.001) this.tap[i] = target;
      else this.moving = true;
      this.step[i] = (this.tap[i] - this.readTap[i]) / 128;
      // The one-pole loss shortens broadband T30 relative to the DC decay.
      const dcTime = spec.rt60 * (spec.hfRatio < 0.5 ? 1.16 : 1.12);
      const roundTrip = (LOG2_M60 * this.tap[i]) / (this.rate * dcTime);
      const gain = exp2(roundTrip);
      const hf = exp2(roundTrip * (1 / spec.hfRatio - 1));
      this.feedback[i] += a * (gain * this.norm - this.feedback[i]);
      const pole = (1 - hf) / (1 + hf);
      const cutoffAlpha = this.started ? this.cutoffAlpha : 1;
      this.pole[i] += cutoffAlpha * (pole - this.pole[i]);
      if (Math.abs(pole - this.pole[i]) < 1e-8) this.pole[i] = pole;
      else dampingSettled = false;
    }
    if (!this.moving) {
      this.pre = pre;
      this.slap = slap;
      this.wet = wet;
    }
    this.settling = this.moving || !dampingSettled;
    this.started = true;
  }

  private read(pos: number, line: number): number {
    if (this.moving) return this.mix[line];
    return this.delays[
      line * (this.mask + 1) + ((pos - this.targetTap[line]) & this.mask)
    ];
  }

  private write(pos: number, line: number, mix: number, drive: number): void {
    const y = mix * this.feedback[line];
    const state = y + this.pole[line] * (this.state[line] - y);
    this.state[line] = state;
    this.delays[line * (this.mask + 1) + pos] = state + drive;
  }

  next(send: number): void {
    if (!this.lines) return;
    const pos = this.position,
      mask = this.mask;
    this.input[pos] = send;
    const early = this.moving
      ? this.interpolateTaps(pos)
      : this.input[(pos - this.pre) & mask];
    const drive = early * this.norm;
    // The first two Walsh-Hadamard rows also supply the stereo return.
    const x0 = this.read(pos, 0),
      x1 = this.read(pos, 1),
      x2 = this.read(pos, 2),
      x3 = this.read(pos, 3);
    const a = x0 + x1,
      b = x0 - x1,
      c = x2 + x3,
      d = x2 - x3;
    let mid = a + c,
      side = b + d,
      third = a - c,
      fourth = b - d;
    if (this.lines === 8) {
      const x4 = this.read(pos, 4),
        x5 = this.read(pos, 5),
        x6 = this.read(pos, 6),
        x7 = this.read(pos, 7);
      const e = x4 + x5,
        f = x4 - x5,
        g = x6 + x7,
        h = x6 - x7;
      const e0 = e + g,
        e1 = f + h,
        e2 = e - g,
        e3 = f - h;
      this.write(pos, 4, mid - e0, drive);
      this.write(pos, 5, side - e1, drive);
      this.write(pos, 6, third - e2, drive);
      this.write(pos, 7, fourth - e3, drive);
      mid += e0;
      side += e1;
      third += e2;
      fourth += e3;
    }
    this.write(pos, 0, mid, drive);
    this.write(pos, 1, side, drive);
    this.write(pos, 2, third, drive);
    this.write(pos, 3, fourth, drive);
    this.mid =
      this.wet *
      (RETURN_GAIN * (0.45 * early + this.norm * mid) +
        this.slap * this.input[(pos - this.slapDelay) & mask]);
    this.side = this.wet * RETURN_GAIN * this.norm * side;
    this.position = (pos + 1) & mask;
  }

  private interpolateTaps(pos: number): number {
    const mask = this.mask;
    this.readPre += this.preStep;
    const preIndex = (pos - Math.floor(this.readPre)) & mask;
    const early = this.input[preIndex];
    for (let i = 0; i < this.lines; i++) {
      this.readTap[i] += this.step[i];
      const tap = this.readTap[i];
      const index = (pos - Math.floor(tap)) & mask;
      const base = i * (mask + 1);
      const y = this.delays[base + index];
      this.mix[i] =
        y + (tap % 1) * (this.delays[base + ((index - 1) & mask)] - y);
    }
    return (
      early + (this.readPre % 1) * (this.input[(preIndex - 1) & mask] - early)
    );
  }
}
