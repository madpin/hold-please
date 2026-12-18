// Alternating glottal purr cycles with two vocal tract resonances.
import { Biquad } from "../../dsp/biquad";
import type { Rng } from "../../dsp/rng";

function cycle(rate: number, hz: number, duty: number) {
  const length = Math.max(2, Math.round(rate / hz));
  const data = new Float32Array(length + 1);
  const chest = new Biquad();
  const throat = new Biquad();
  const lip = new Biquad();
  chest.configure("bandpass", rate, 150, 2);
  throat.configure("bandpass", rate, 400, 3);
  lip.configure("lowpass", rate, 800);
  // Warm the filters for one cycle before recording the periodic waveform.
  for (let i = 0; i < 2 * length; i++) {
    const p = (i % length) / (length * duty);
    const pulse = (p < 1 ? 4 * p * (1 - p) : 0) - (2 * duty) / 3;
    data[i % length] = lip.next(
      2 * pulse +
        4 * chest.nextBandpass(pulse) +
        2 * throat.nextBandpass(pulse),
    );
  }
  data[length] = data[0];
  return data;
}

function breathingPhase(rate: number, wave: Float32Array, rng: Rng) {
  const max = Math.round((2 + rng.uniform()) * rate);
  const samples = new Float32Array(max + wave.length * 2);
  let phase = 0;
  let step = 1;
  let breath = 0;
  let breathStep = 0;
  let i = 0;
  for (; i < samples.length; i++) {
    const k = phase | 0;
    const value = wave[k] + (wave[k + 1] - wave[k]) * (phase - k);
    if ((i & 63) === 0)
      breathStep = ((rng.uniform() - 0.5) * 0.035 - breath) / 64;
    breath += breathStep;
    samples[i] = value + breath;
    phase += step;
    if (phase >= wave.length - 1) {
      if (i >= max) break;
      phase -= wave.length - 1;
      step = 0.96 + 0.08 * rng.uniform();
    }
  }
  return samples.subarray(0, i + 1);
}

export class Purr {
  end = 0;
  private begin = 0;
  private phaseStart = 0;
  private direction = 0;
  private readonly breaths: Float32Array[];
  private readonly fade: number;
  constructor(
    private readonly rate: number,
    private readonly rng: Rng,
  ) {
    const out = cycle(rate, 22, 0.18);
    const into = cycle(rate, 23.2, 0.22);
    this.breaths = [out, into, out, into].map((wave) =>
      breathingPhase(rate, wave, rng),
    );
    this.fade = 1 / (rate * 1.25);
  }

  start(frame: number, duration: number) {
    this.begin = this.phaseStart = frame;
    this.end =
      frame + Math.round(Math.max(0, Math.min(120, duration)) * this.rate);
    this.direction = this.rng.uint32() & 2;
  }

  private locate(frame: number) {
    while (frame >= this.phaseStart + this.breaths[this.direction].length) {
      this.phaseStart += this.breaths[this.direction].length;
      this.direction = ((this.direction ^ 1) & 1) + (this.rng.uint32() & 2);
    }
    return this.breaths[this.direction];
  }

  mix(
    frame: number,
    mid: Float64Array,
    _side: Float64Array,
    from: number,
    to: number,
    gain: number,
  ) {
    from = Math.max(from, this.begin - frame);
    to = Math.min(to, this.end - frame);
    while (from < to) {
      const breath = this.locate(frame + from);
      const offset = frame - this.phaseStart;
      const stop = Math.min(to, breath.length - offset);
      if (
        (frame + from - this.begin) * this.fade >= 1 &&
        (this.end - frame - stop) * this.fade >= 1
      ) {
        for (let i = from; i < stop; i++) mid[i] += breath[i + offset] * gain;
      } else {
        for (let i = from; i < stop; i++)
          mid[i] +=
            breath[i + offset] *
            gain *
            Math.min(
              1,
              (frame + i - this.begin) * this.fade,
              (this.end - frame - i) * this.fade,
            );
      }
      from = stop;
    }
  }
}
