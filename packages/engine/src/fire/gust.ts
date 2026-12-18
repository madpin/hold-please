// Seeded flame puffing, slow draft drift and shared wind gain.
import type { Rng } from "../dsp/rng";
import { Gate } from "./gate";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK } from "./trims";

// Smooth interpolation of alternating random extrema suppresses fast edges.
// Independent heights and knot times keep the puffing from becoming periodic.
class GustNoise {
  private phase = 0;
  private from = 0;
  private to: number;
  private speed = 1;

  constructor(
    private readonly rng: Rng,
    private readonly jitter: number,
  ) {
    this.to = (rng.uniform() < 0.5 ? -1 : 1) * (0.55 + 0.45 * rng.uniform());
  }

  advance(cycles: number) {
    this.phase += 2 * cycles * this.speed;
    if (this.phase >= 1) {
      this.phase -= 1;
      this.from = this.to;
      this.to = -Math.sign(this.from) * (0.55 + 0.45 * this.rng.uniform());
      this.speed = 1 + this.jitter * (2 * this.rng.uniform() - 1);
    }
    const t = this.phase;
    return this.from + (this.to - this.from) * t * t * (3 - 2 * t);
  }
}

export function createGust(init: FireComponentInit): FireComponent {
  const gate = new Gate(init.rate);
  const puff = new GustNoise(init.rng(0, 0), 0.15);
  const drift = new GustNoise(init.rng(0, 1), 0.7);
  const seconds = BLOCK / init.rate;
  let previous = 1;
  return {
    gate,
    block() {
      gate.target = 1;
    },
    render(drive) {
      const rate = Math.max(0.3, Math.min(3, drive.d.flickerHz));
      const depth = 0.15 + 0.45 * drive.p.burn.flicker;
      const wind = 1 + 0.25 * (drive.windGust - 0.5);
      const next =
        wind *
        (1 + depth * puff.advance(seconds * rate)) *
        (1 + 0.045 * drift.advance(seconds * 0.17));
      const increment = (next - previous) / BLOCK;
      for (let i = 0; i < BLOCK; i++)
        drive.gust[i] = 1 + (previous + (i + 1) * increment - 1) * gate.gain[i];
      previous = next;
    },
  };
}
