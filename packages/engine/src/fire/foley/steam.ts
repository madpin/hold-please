// Seeded water-on-stones hiss envelopes and cooling iron.
import { Biquad } from "../../dsp/biquad";
import { white } from "../../dsp/noise";
import type { Rng } from "../../dsp/rng";
import { ImpactBank, IronTicks } from "./poker";

export class Steam extends ImpactBank {
  constructor(rate: number, rng: Rng) {
    super(rng, 0.08);
    const hiss = new Biquad();
    hiss.configure("bandpass", rate, 5400, 0.9);
    const ticks = new IronTicks(rate, rng);
    const attack = 1 / (0.008 * rate);
    for (let variation = 0; variation < 4; variation++) {
      const duration = Math.ceil(rate * (0.5 + 1.5 * rng.uniform()));
      const pcm = new Float32Array(duration);
      ticks.start(0, 0.5, 10, 25);
      hiss.reset();
      for (let i = 0; i < duration; i++) {
        const envelope = Math.min(1, i * attack) * ((duration - i) / duration);
        pcm[i] =
          2.4 * envelope * hiss.nextBandpass(white(rng)) +
          0.5 * ticks.sample(i);
      }
      this.sounds.push(pcm);
    }
  }
}
