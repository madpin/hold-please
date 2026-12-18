// Allocation-free component gain ramp. step() returns this reusable interval.
import { BLOCK, GATE_SECONDS } from "./trims";
export class Gate {
  target: 0 | 1 = 0;
  start = 0;
  end = 0;
  readonly gain = new Float64Array(BLOCK);
  private readonly increment: number;
  constructor(rate: number) {
    this.increment = 1 / (rate * GATE_SECONDS);
  }
  get active() {
    return this.end > 0 || this.target > 0;
  }
  get value() {
    return this.end;
  }
  step(): this {
    this.start = this.end;
    if (this.start === this.target) {
      if (this.gain[0] !== this.target) this.gain.fill(this.target);
      return this;
    }
    const inc = this.target ? this.increment : -this.increment;
    for (let i = 0; i < BLOCK; i++) {
      this.end = this.target
        ? Math.min(1, this.end + inc)
        : Math.max(0, this.end + inc);
      this.gain[i] = this.end;
    }
    return this;
  }
}
