// Three spatially separated cricket pulse trains and distant owl calls.
import { sin } from "../../dsp/math";
import { hash, type Rng } from "../../dsp/rng";
import { BLOCK } from "../trims";

class Cricket {
  readonly cycle: Float32Array;
  readonly period: number;
  readonly offset: number;
  readonly chirpEnd: number;

  constructor(rate: number, temperature: number, rng: Rng) {
    const chirpRate = 2 + temperature * 1.35 + rng.uniform() * 0.65;
    this.period = Math.ceil(rate / chirpRate);
    this.cycle = new Float32Array(this.period + BLOCK);
    this.offset = Math.floor(rng.uniform() * this.period);
    const hz = Math.min(3000 + 1950 * rng.uniform(), rate * 0.45);
    const pulse = Math.ceil(rate * (0.013 + 0.005 * rng.uniform()));
    const interval = Math.ceil(pulse * 1.55);
    const count = 3 + Math.floor(rng.uniform() * 3);
    this.chirpEnd = (count - 1) * interval + pulse;
    for (let n = 0; n < count; n++) {
      const gain = (0.8 + rng.uniform() * 0.4) * 1.65;
      for (let i = 0; i < pulse; i++) {
        const window = sin((Math.PI * i) / pulse);
        this.cycle[n * interval + i] =
          gain * window * window * sin((2 * Math.PI * hz * i) / rate);
      }
    }
    for (let i = 0; i < BLOCK; i++)
      this.cycle[this.period + i] = this.cycle[i % this.period];
  }
}

export class Night {
  private readonly left: Cricket;
  private readonly centre: Cricket;
  private readonly right: Cricket;
  private readonly owlSeed: number;
  private owlEpochEnd = -1;
  private owlStart = 0;
  private owlEnd = 0;
  private readonly owl: Float32Array;
  private readonly noteSpacing: number;

  constructor(
    private readonly rate: number,
    rng: Rng,
  ) {
    const temperature = rng.uniform();
    this.left = new Cricket(rate, temperature, rng);
    this.centre = new Cricket(rate, temperature, rng);
    this.right = new Cricket(rate, temperature, rng);
    this.owlSeed = rng.uint32();
    this.noteSpacing = Math.ceil(rate * 0.53);
    this.owl = new Float32Array(Math.ceil(rate * 0.36));
    const pitch = 340 + rng.uniform() * 85;
    let phase = 0;
    for (let i = 0; i < this.owl.length; i++) {
      const t = i / this.owl.length;
      const window = 4 * t * (1 - t);
      phase +=
        ((2 * Math.PI) / rate) * Math.min(rate * 0.42, pitch * (1 - 0.11 * t));
      this.owl[i] =
        0.44 * window * window * (sin(phase) + 0.07 * sin(2 * phase));
    }
  }

  private prepareOwl(frame: number) {
    if (
      frame >= this.owlEpochEnd ||
      frame < this.owlEpochEnd - this.rate * 48
    ) {
      // One seeded call per epoch makes arbitrary starts independent of earlier calls.
      const epoch = Math.floor(frame / (this.rate * 48));
      const draw = hash(this.owlSeed, 0, epoch);
      this.owlEpochEnd = (epoch + 1) * this.rate * 48;
      this.owlStart = Math.floor(
        (epoch * 48 + 4 + (24 * draw) / 2 ** 32) * this.rate,
      );
      this.owlEnd =
        this.owlStart + (1 + (draw & 1)) * this.noteSpacing + this.owl.length;
    }
  }

  mix(
    frame: number,
    mid: Float64Array,
    side: Float64Array,
    from: number,
    to: number,
    gain: number,
    crickets: boolean,
  ) {
    if (crickets) {
      const at = frame + from;
      const l = this.left,
        c = this.centre,
        r = this.right;
      let li = (at + l.offset) % l.period,
        ci = (at + c.offset) % c.period,
        ri = (at + r.offset) % r.period;
      const left = l.cycle,
        centre = c.cycle,
        right = r.cycle;
      const length = to - from;
      if (
        li < l.chirpEnd ||
        li + length > l.period ||
        ci < c.chirpEnd ||
        ci + length > c.period ||
        ri < r.chirpEnd ||
        ri + length > r.period
      )
        for (let i = from; i < to; i++) {
          const a = left[li++],
            b = right[ri++];
          mid[i] += gain * (a + centre[ci++] + b);
          side[i] += gain * 0.55 * (a - b);
        }
    }
    for (let i = from; i < to; ) {
      this.prepareOwl(frame + i);
      const end = Math.min(to, this.owlEpochEnd - frame);
      const last = Math.min(end, this.owlEnd - frame);
      for (let j = Math.max(i, this.owlStart - frame); j < last; j++) {
        const note = (frame + j - this.owlStart) % this.noteSpacing;
        if (note < this.owl.length) mid[j] += gain * this.owl[note];
      }
      i = end;
    }
  }
}
