// Kettle bubble sweeps, boiling noise and steam whistle.
import { Biquad } from "../../dsp/biquad";
import { cos, exp2, LN2, sin } from "../../dsp/math";
import type { Rng } from "../../dsp/rng";

function durationFrames(seconds: number, rate: number) {
  return Math.round(Math.max(0, Math.min(600, seconds)) * rate);
}

function mixWhistle(
  jet: Float32Array,
  roar: Float32Array,
  jetAt: number,
  roarAt: number,
  mid: Float64Array,
  side: Float64Array,
  from: number,
  to: number,
  gain: number,
) {
  while (from < to) {
    const end =
      from + Math.min(to - from, jet.length - jetAt, roar.length - roarAt);
    for (; from < end; from++) {
      const value = (jet[jetAt++] + roar[roarAt++]) * gain;
      mid[from] += value;
      side[from] += 0.22 * value;
    }
    if (jetAt === jet.length) jetAt = 0;
    if (roarAt === roar.length) roarAt = 0;
  }
}

export class Kettle {
  end = 0;
  private begin = 0;
  private boil = 0;
  private whistle = 0;
  private cool = 0;
  private heatSlope = 0;
  private boilSlope = 0;
  private whistleSlope = 0;
  private coolSlope = 0;
  private nextBubble = 0;
  private bubbleEnd = 0;
  private bubbleLength = 1;
  private phase = 0;
  private delta = 0;
  private sweep = 1;
  private readonly roar: Float32Array;
  private readonly jet: Float32Array;
  private readonly mask: number;
  private roarOffset = 0;
  private jetOffset = 0;

  constructor(
    private readonly rate: number,
    private readonly rng: Rng,
  ) {
    const length = 2 ** Math.ceil(Math.log2(rate * 1.5));
    this.mask = length - 1;
    this.roar = new Float32Array(length);
    this.jet = new Float32Array(length);
    const high = new Biquad();
    high.configure("highpass", rate, 200);
    const low = new Biquad();
    low.configure("lowpass", rate, 1500);
    const jet = new Biquad();
    // An integer number of carrier and modulation cycles keeps the whistle loop continuous.
    const cycles = Math.round(((2700 + rng.uniform() * 600) * length) / rate);
    const hz = (cycles * rate) / length;
    for (let i = -512; i < length; i++) {
      const flow = (2 * Math.PI * i) / length;
      const phase = cycles * (flow + 0.04 * sin(flow));
      if ((i & 127) === 0)
        jet.configure("bandpass", rate, hz * (1 + 0.04 * cos(flow)), 60);
      const noise = 2 * rng.uniform() - 1;
      const tone = jet.nextBandpass(sin(phase));
      const roar = low.next(high.next(noise));
      if (i >= 0) {
        this.jet[i] = 1.125 * (tone + 0.1 * sin(2 * phase));
        // Taper only the noise seam; the whistle stays continuously voiced.
        this.roar[i] = 3.5 * roar * Math.min(1, i / 32, (length - i) / 32);
      }
    }
  }

  start(
    frame: number,
    heat: number,
    boil: number,
    whistle: number,
    cool: number,
  ) {
    this.begin = this.nextBubble = frame;
    this.boil = frame + durationFrames(heat, this.rate);
    this.whistle = this.boil + durationFrames(boil, this.rate);
    this.cool = this.whistle + durationFrames(whistle, this.rate);
    this.end = this.cool + durationFrames(cool, this.rate);
    this.heatSlope = 1 / Math.max(1, this.boil - frame);
    this.boilSlope = 1 / Math.max(1, this.whistle - this.boil);
    this.whistleSlope =
      1 / Math.max(1, Math.min(this.cool - this.whistle, this.rate * 5));
    this.coolSlope = 1 / Math.max(1, this.end - this.cool);
    this.roarOffset = (this.rng.uint32() & this.mask) - frame;
    this.jetOffset = (this.rng.uint32() & this.mask) - frame;
    this.bubbleEnd = 0;
  }

  private bubble(frame: number, activity: number) {
    if (frame >= this.nextBubble) {
      this.bubbleLength = Math.max(
        1,
        Math.round((0.01 + 0.07 * this.rng.uniform()) * this.rate),
      );
      this.bubbleEnd = frame + this.bubbleLength;
      this.nextBubble =
        this.bubbleEnd +
        Math.round(
          (this.rate * (0.65 + 0.7 * this.rng.uniform())) / (1 + 12 * activity),
        );
      this.phase = 0;
      this.delta =
        (2 * Math.PI * (500 + 2500 * this.rng.uniform())) / this.rate;
      this.sweep = exp2(1 / (this.bubbleLength * LN2));
    }
    if (frame >= this.bubbleEnd) return 0;
    const t = (this.bubbleEnd - frame) / this.bubbleLength;
    const wave = sin(this.phase);
    this.phase += this.delta;
    this.delta *= this.sweep;
    return wave * 3 * (1 - t) * t;
  }

  sample(frame: number) {
    if (frame < this.begin || frame >= this.end) return 0;
    if (frame < this.boil)
      return this.bubble(frame, (frame - this.begin) * this.heatSlope);
    const roar = this.roar[(frame + this.roarOffset) & this.mask];
    if (frame < this.whistle)
      return roar * (frame - this.boil) * this.boilSlope;
    const level = Math.min(1, (this.end - frame) * this.coolSlope);
    const tone =
      this.cool > this.whistle
        ? this.jet[(frame + this.jetOffset) & this.mask] *
          Math.min(1, (frame - this.whistle) * this.whistleSlope)
        : 0;
    const bubble = frame >= this.cool ? this.bubble(frame, level) : 0;
    return (roar + tone + bubble) * level;
  }

  mix(
    frame: number,
    mid: Float64Array,
    side: Float64Array,
    from: number,
    to: number,
    gain: number,
  ) {
    to = Math.min(to, this.end - frame);
    const jet = this.jet,
      roar = this.roar,
      mask = this.mask;
    const j = frame + this.jetOffset,
      r = frame + this.roarOffset;
    if (frame + from >= this.begin && frame + to <= this.boil) {
      // Heating bubbles have long silent intervals with no state to advance.
      while (from < to) {
        const at = frame + from;
        if (at >= this.bubbleEnd && at < this.nextBubble) {
          from = this.nextBubble - frame;
          continue;
        }
        const value =
          this.bubble(at, (at - this.begin) * this.heatSlope) * gain;
        mid[from] += value;
        side[from++] += 0.22 * value;
      }
    } else if (frame + from >= this.boil && frame + to <= this.whistle) {
      for (let i = from; i < to; i++) {
        const value =
          roar[(i + r) & mask] *
          (frame + i - this.boil) *
          this.boilSlope *
          gain;
        mid[i] += value;
        side[i] += 0.22 * value;
      }
    } else if (
      frame + from >= this.whistle &&
      frame + to <= this.cool &&
      (frame + from - this.whistle) * this.whistleSlope >= 1
    ) {
      mixWhistle(
        jet,
        roar,
        (from + j) & mask,
        (from + r) & mask,
        mid,
        side,
        from,
        to,
        gain,
      );
    } else {
      for (let i = from; i < to; i++) {
        const value = this.sample(frame + i) * gain;
        mid[i] += value;
        side[i] += 0.22 * value;
      }
    }
  }
}
