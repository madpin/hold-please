// One line-source thunder voice and its control-rate envelope.
import { exp2, LN2, log2 } from "../dsp/math";
import { white } from "../dsp/noise";
import { Rng } from "../dsp/rng";
import { CRACK_TRIM, THUNDER_TRIM } from "../gain-staging";
import { ThunderPlan } from "./plan";
import { cutoff, type resolveStrike } from "./strike";

export class ThunderVoice {
  readonly plan = new ThunderPlan();
  left = 1;
  right = 1;
  life = 0;
  age = 0;
  last = 0;
  fadeAge = 0;
  private readonly rng = new Rng(0);
  private readonly bins = new Float64Array(403);
  private readonly starts = new Uint32Array(192);
  private readonly amplitudes = new Float64Array(192);
  private pulses = 0;
  private started = 0;
  private ended = 0;
  private wave = 0;
  private slope = 0;
  private width = 1;
  private share = 0;
  private binFrames = 1;
  private lastArrival = 0;
  private decay = 0;
  private burstFrames = 0;
  private hp = 0;
  private shelfAlpha = 0;
  private shelfGain = 0;
  private level = 0;
  private radius = 0;
  private c = 0;
  private env = 0;
  private ratio = 1;
  /** Current envelope times level: how loud the voice is right now. */
  get loudness() {
    return this.env * this.level;
  }
  private brown = 0;
  private air = 0;
  private alpha = 0;
  private bass = 0;
  private burst = 0;
  private crackLow = 0;

  constructor(private readonly rate: number) {}
  prepare(
    strike: ReturnType<typeof resolveStrike>,
    roll: number,
    power: number,
    mono: boolean,
  ) {
    const { plan, pan, crackShare, distM, flashSeed } = strike;
    const rate = this.rate;
    this.bins.fill(0);
    this.pulses = this.started = this.ended = this.age = 0;
    this.env = 0;
    this.wave =
      this.slope =
      this.last =
      this.bass =
      this.burst =
      this.air =
      this.brown =
      this.crackLow =
        0;
    this.level = strike.level;
    this.radius = plan.min;
    this.c = strike.c;
    this.share = Math.sqrt(crackShare);
    this.left = Math.sqrt(1 - (mono ? 0 : pan));
    this.right = Math.sqrt(1 + (mono ? 0 : pan));
    this.life = Math.ceil((plan.duration + 3) * rate);
    this.rng.reset(flashSeed);
    this.binFrames = Math.max(1, Math.round(rate / 10));
    this.lastArrival = Math.min(
      this.life - 1,
      Math.round(((plan.max - plan.min) / strike.c) * rate),
    );
    this.decay = roll === 0 ? 0 : exp2(-1 / (LN2 * rate * 0.6 * roll));
    this.hp = 1 - exp2((-2 * Math.PI * 400) / (rate * LN2));
    this.shelfAlpha = 1 - exp2((-2 * Math.PI * 150) / (rate * LN2));
    this.shelfGain = exp2((4 * power) / 6.0206) - 1;
    this.burstFrames = Math.ceil((0.03 + 0.05 * this.rng.uniform()) * rate);
    const width = Math.max(
      1,
      Math.round(rate * Math.min(0.002, 0.0004 + (0.00053 * distM) / 1000)),
    );
    this.width = width;
    for (let k = 0; k < plan.count; k++) {
      const frame = Math.round(plan.arrival[k] * rate);
      const a = plan.amplitude[k];
      const b = Math.floor(frame / this.binFrames);
      // Convolving twice gives the five-tap binomial kernel.
      for (let j = -2; j <= 2; j++) {
        const index = b + j;
        if (index >= 0 && index < this.bins.length)
          this.bins[index] +=
            (a * a * (j === 0 ? 6 : Math.abs(j) === 1 ? 4 : 1)) / 16;
      }
      if (crackShare && plan.arrival[k] < 1.5) {
        let j = this.pulses++;
        while (j > 0 && this.starts[j - 1] > frame) {
          this.starts[j] = this.starts[j - 1];
          this.amplitudes[j] = this.amplitudes[j - 1];
          j--;
        }
        this.starts[j] = frame;
        this.amplitudes[j] = this.share * a;
      }
    }
    for (let i = 0; i < this.bins.length; i++)
      this.bins[i] =
        0.5 * log2(Math.max(1e-14, this.bins[i] * (1 - crackShare)));
  }

  next(crackGain = 1) {
    const i = this.age++;
    if (i % this.binFrames === 0 && i <= this.lastArrival) {
      const b = Math.min(401, Math.floor(i / this.binFrames));
      this.env = exp2(this.bins[b]);
      this.ratio = exp2((this.bins[b + 1] - this.bins[b]) / this.binFrames);
    }
    if (i === this.lastArrival + 1) this.ratio = this.decay;
    if ((i & 127) === 0)
      this.alpha =
        1 -
        exp2(
          (-2 * Math.PI * cutoff(this.radius + (this.c * i) / this.rate)) /
            (this.rate * LN2),
        );
    const w = white(this.rng);
    this.brown += 0.02 * (w - this.brown);
    this.air += this.alpha * (this.brown - this.air);
    let sample = this.air * this.env * THUNDER_TRIM;
    this.env *= this.ratio;
    if (
      this.share &&
      (this.ended < this.pulses ||
        i < this.burstFrames ||
        Math.abs(this.crackLow) > 1e-12)
    ) {
      while (this.started < this.pulses && i === this.starts[this.started]) {
        const a = this.amplitudes[this.started++];
        this.wave += a;
        this.slope -= (2 * a) / this.width;
      }
      while (
        this.ended < this.pulses &&
        i === this.starts[this.ended] + this.width
      ) {
        const a = this.amplitudes[this.ended++];
        this.wave += a;
        this.slope += (2 * a) / this.width;
      }
      if (this.ended === this.started) {
        this.wave = 0;
        this.slope = 0;
      }
      let impulse = this.wave;
      this.wave += this.slope;
      if (i < this.burstFrames) {
        const t = 1 - i / this.burstFrames;
        this.burst += (0.015 + 0.6 * t * t) * (w - this.burst);
        impulse += 0.22 * this.share * t * t * this.burst;
      }
      this.crackLow += this.hp * (impulse - this.crackLow);
      sample += crackGain * CRACK_TRIM * (impulse - this.crackLow);
    }
    this.bass += this.shelfAlpha * (sample - this.bass);
    this.last =
      (sample + this.shelfGain * this.bass) *
      this.level *
      Math.min(1, (i + 1) / 32, (this.life - i) / 128);
    return this.last;
  }
}
