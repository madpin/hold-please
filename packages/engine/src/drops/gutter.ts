// Seeded downpipe, slow bubble drips and damped feedback delay.
import { exp2, LN2 } from "../dsp/math";
import { hash, Rng } from "../dsp/rng";
import { DropVoice } from "./voice";

const GUTTER_TRIM = 0.155;

export class Gutter {
  static readonly capacity = 4;
  readonly lengthMeters: number;
  private readonly pipe: Float64Array;
  private readonly schedule: Rng;
  private readonly marks: Rng;
  private readonly bubbles: DropVoice[];
  private readonly damping: number;
  private live = 0;
  private write = 0;
  private filtered = 0;
  private wait: number;
  private active = false;
  dripCount = 0;

  constructor(
    private readonly rate: number,
    seed: number,
  ) {
    this.schedule = new Rng(hash(seed, 8, 0));
    this.marks = new Rng(hash(seed, 8, 1));
    this.lengthMeters = 0.5 + 1.5 * this.marks.uniform();
    this.wait = this.schedule.exponential(1);
    this.pipe = new Float64Array(
      Math.ceil((2 * this.lengthMeters * rate) / 325) + 2,
    );
    this.damping = 1 - exp2((-2 * Math.PI * 3000) / (LN2 * rate));
    this.bubbles = Array.from(
      { length: Gutter.capacity },
      (_, i) => new DropVoice(rate, new Rng(hash(seed, 8, 2 + i))),
    );
  }

  delaySamples(temperature: number) {
    return Math.max(
      1,
      (2 * this.lengthMeters * this.rate) /
        (331.3 + 0.606 * Math.max(-10, Math.min(40, temperature))),
    );
  }

  block(
    left: Float64Array,
    right: Float64Array,
    intensity: number,
    weight: number,
    gain: number,
    temperature: number,
    slots = Gutter.capacity,
    hits?: Uint8Array,
  ) {
    if (weight <= 0.02) {
      if (this.active) {
        this.pipe.fill(0);
        this.filtered = 0;
        this.live = 0;
        this.active = false;
      }
      return;
    }
    this.active = true;
    const hazard = (0.5 + 2.5 * intensity) / this.rate;
    const delay = this.delaySamples(temperature);
    const whole = Math.floor(delay);
    const fraction = delay - whole;
    const pipe = this.pipe;
    let read = this.write - whole;
    if (read < 0) read += pipe.length;
    for (let n = 0; n < left.length; n++) {
      this.wait -= hazard;
      if (this.wait <= 0) {
        this.wait += this.schedule.exponential(1);
        this.dripCount++;
        if (this.live < slots) {
          if (hits) hits[n] = 1;
          const bubble = this.bubbles[this.live++];
          const hz = 600 + 900 * this.marks.uniform();
          const tau = bubble.startBubble(3.26 / hz);
          bubble.remaining = Math.ceil(7 * tau * this.rate);
          bubble.left = 0.7 + 0.3 * this.marks.uniform();
        }
      }
      let input = 0;
      for (let v = this.live - 1; v >= 0; v--) {
        const bubble = this.bubbles[v];
        input += bubble.next() * bubble.left;
        if (!bubble.remaining) {
          this.bubbles[v] = this.bubbles[--this.live];
          this.bubbles[this.live] = bubble;
        }
      }
      const previous = read === 0 ? pipe.length - 1 : read - 1;
      const echo = pipe[read] + fraction * (pipe[previous] - pipe[read]);
      this.filtered += this.damping * (echo - this.filtered);
      if (Math.abs(this.filtered) < 1e-20) this.filtered = 0;
      const signal = input + 0.85 * this.filtered;
      pipe[this.write] = Math.abs(signal) < 1e-20 ? 0 : signal;
      if (++read === pipe.length) read = 0;
      if (++this.write === pipe.length) this.write = 0;
      // Soften coincident direct and reflected pressure peaks at the pipe mouth.
      const pressure = signal * GUTTER_TRIM;
      const sample =
        (gain * pressure) / Math.sqrt(1 + 100 * pressure * pressure);
      left[n] += sample;
      right[n] += sample;
    }
  }
}
