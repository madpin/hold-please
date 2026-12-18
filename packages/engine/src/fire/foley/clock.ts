// Seeded pendulum escapement and absolute tick grid.
import { Biquad } from "../../dsp/biquad";
import { exp2, LN2, sin } from "../../dsp/math";
import { hash, type Rng } from "../../dsp/rng";

function tick(rate: number, rng: Rng, tuning: number) {
  const data = new Float32Array(Math.ceil(rate * 0.15));
  const hp = new Biquad();
  hp.configure("highpass", rate, 200);
  const body = new Biquad();
  body.configure("bandpass", rate, 1200, 3);
  const bands = [6500, 3200, 1400].map((frequency) => {
    const filter = new Biquad();
    filter.configure("bandpass", rate, frequency * tuning, 8);
    return filter;
  });
  const decay = [0.03, 0.02, 0.01].map((tau) => exp2(-1 / (rate * tau * LN2)));
  const env = [4.5, 2.2, 1.6];
  let blip = 0.18;
  const blipDecay = exp2(-1 / (rate * 0.0015 * LN2));
  for (let i = 0; i < data.length; i++) {
    const noise = hp.next(2 * rng.uniform() - 1);
    let mix = 0;
    for (let j = 0; j < bands.length; j++) {
      mix += bands[j].nextBandpass(noise) * env[j];
      env[j] *= decay[j];
    }
    const phase = (2 * Math.PI * i * tuning) / rate;
    mix += blip * (sin(phase * 10000) + sin(phase * 8000));
    blip *= blipDecay;
    data[i] = 2.45 * (mix + 0.35 * body.nextBandpass(mix));
  }
  return data;
}

export class Clock {
  private readonly seed: number;
  private readonly sounds: Float32Array[];
  private next = -1;
  private onset = 0;
  private index = 0;

  constructor(
    private readonly rate: number,
    rng: Rng,
  ) {
    this.seed = rng.uint32();
    this.sounds = [tick(rate, rng, 1.08), tick(rate, rng, 0.92)];
  }

  tickFrame(index: number) {
    if (index === 0) return 0;
    const jitter = hash(this.seed, 0, index) / 4294967296 - 0.5;
    return (
      Math.round(index * this.rate) + Math.trunc(jitter * this.rate * 0.003)
    );
  }

  private locate(frame: number) {
    if (frame >= this.next || frame < this.onset) {
      this.index = Math.round(frame / this.rate);
      this.onset = this.tickFrame(this.index);
      if (frame < this.onset) this.onset = this.tickFrame(--this.index);
      this.next = this.tickFrame(this.index + 1);
    }
  }

  mix(
    frame: number,
    mid: Float64Array,
    side: Float64Array,
    from: number,
    to: number,
    gain: number,
  ) {
    while (from < to) {
      this.locate(frame + from);
      const sound = this.sounds[this.index & 1];
      const stop = Math.min(to, this.onset - frame + sound.length);
      const offset = frame - this.onset;
      for (let i = from; i < stop; i++) {
        const sample = sound[offset + i] * gain;
        mid[i] += sample;
        side[i] -= 0.25 * sample;
      }
      from = this.next - frame;
    }
  }
}
