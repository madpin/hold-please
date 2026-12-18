// RBJ biquads in transposed direct form II.
import { cos, exp2, sin } from "./math";

export type FilterType =
  | "lowpass"
  | "highpass"
  | "bandpass"
  | "lowshelf"
  | "highshelf"
  | "peaking";

export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  configure(
    type: FilterType,
    rate: number,
    frequency: number,
    q = Math.SQRT1_2,
    gainDb = 0,
  ): void {
    const w = 6.283185307179586 * Math.min(frequency / rate, 0.495);
    const c = cos(w);
    const s = sin(w);
    const alpha = s / (2 * q);
    const a = exp2(gainDb * 0.08304820237218406);
    let b0: number;
    let b1: number;
    let b2: number;
    let a0 = 1 + alpha;
    let a1 = -2 * c;
    let a2 = 1 - alpha;
    switch (type) {
      case "lowpass":
        b1 = 1 - c;
        b0 = b2 = b1 / 2;
        break;
      case "highpass":
        b1 = -(1 + c);
        b0 = b2 = -b1 / 2;
        break;
      case "bandpass":
        b0 = alpha;
        b1 = 0;
        b2 = -alpha;
        break;
      case "peaking":
        b0 = 1 + alpha * a;
        b1 = a1;
        b2 = 1 - alpha * a;
        a0 = 1 + alpha / a;
        a2 = 1 - alpha / a;
        break;
      case "lowshelf":
      case "highshelf": {
        const sign = type === "lowshelf" ? 1 : -1;
        const sum = a + 1;
        const diff = a - 1;
        const shelf = Math.sqrt(2 * a) * s;
        b0 = a * (sum - sign * diff * c + shelf);
        b1 = sign * 2 * a * (diff - sign * sum * c);
        b2 = a * (sum - sign * diff * c - shelf);
        a0 = sum + sign * diff * c + shelf;
        a1 = -sign * 2 * (diff + sign * sum * c);
        a2 = sum + sign * diff * c - shelf;
        break;
      }
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
  }

  next(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  // RBJ bandpass has b1 = 0 and b2 = -b0.
  nextBandpass(x: number): number {
    const input = this.b0 * x;
    const y = input + this.z1;
    this.z1 = this.z2 - this.a1 * y;
    this.z2 = -input - this.a2 * y;
    return y;
  }

  private b0Step = 0;
  private a1Step = 0;
  private a2Step = 0;

  rampBandpass(rate: number, frequency: number, q: number, frames: number) {
    const b0 = this.b0,
      a1 = this.a1,
      a2 = this.a2;
    this.configure("bandpass", rate, frequency, q);
    this.b0Step = (this.b0 - b0) / frames;
    this.a1Step = (this.a1 - a1) / frames;
    this.a2Step = (this.a2 - a2) / frames;
    this.b0 = b0;
    this.a1 = a1;
    this.a2 = a2;
  }

  nextRampedBandpass(x: number) {
    this.b0 += this.b0Step;
    this.a1 += this.a1Step;
    this.a2 += this.a2Step;
    return this.nextBandpass(x);
  }

  reset(): void {
    this.z1 = 0;
    this.z2 = 0;
  }

  magnitude(rate: number, frequency: number): number {
    const w = (6.283185307179586 * frequency) / rate;
    const c = cos(w);
    const c2 = cos(2 * w);
    const s = sin(w);
    const s2 = sin(2 * w);
    const nr = this.b0 + this.b1 * c + this.b2 * c2;
    const ni = this.b1 * s + this.b2 * s2;
    const dr = 1 + this.a1 * c + this.a2 * c2;
    const di = this.a1 * s + this.a2 * s2;
    return Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di));
  }
}
