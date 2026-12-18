// White, Kellet pink, leaky brown, and exponentially decaying shot noise.
import { exp2, LN2 } from "./math";
import type { Rng } from "./rng";

export function white(rng: Rng): number {
  return 2 * rng.uniform() - 1;
}

export class Pink {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;

  next(w: number): number {
    this.b0 = 0.99765 * this.b0 + w * 0.099046;
    this.b1 = 0.963 * this.b1 + w * 0.2965164;
    this.b2 = 0.57 * this.b2 + w * 1.0526913;
    return this.b0 + this.b1 + this.b2 + w * 0.1848;
  }
}

export class Brown {
  private y = 0;

  next(w: number): number {
    this.y += 0.02 * (w - this.y);
    return this.y;
  }
}

export class ShotNoise {
  private envelope = 0;
  private remaining = 0;
  private eventsPerSample = 0;
  private decay = 0;
  private amplitude = 0;

  constructor(
    private readonly rng: Rng,
    private readonly sampleRate: number,
  ) {
    this.remaining = rng.exponential(1);
  }

  configure(rate: number, tau: number, amplitude: number): void {
    this.eventsPerSample = rate / this.sampleRate;
    this.decay = exp2(-1 / (LN2 * tau * this.sampleRate));
    this.amplitude = amplitude;
  }

  next(eventsPerSample = this.eventsPerSample): number {
    this.envelope *= this.decay;
    // Keep the remaining hazard when the rate changes so updates preserve Poisson arrivals.
    this.remaining -= eventsPerSample;
    while (this.remaining <= 0) {
      this.envelope +=
        (this.amplitude * (0.6 + 0.8 * this.rng.uniform())) / 0.9;
      this.remaining += this.rng.exponential(1);
    }
    return this.envelope;
  }
}
