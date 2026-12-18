// Fixed Poisson candidate streams on the absolute sample clock.
import { exp2, LN2 } from "../dsp/math";
import { hash, Rng } from "../dsp/rng";
import { FIRE_BASE, FIRE_CODES } from "./ids";

export const MAX_RATE = [140, 24, 12] as const;
const cutoff = MAX_RATE.map((rate) => exp2(-rate / LN2));
class Bin {
  key = -1;
  count = 0;
  cursor = 0;
  frames = new Float64Array(256);
  uniforms = new Float64Array(256 * 4);
}
export class Candidates {
  private bins = Array.from({ length: 9 }, () => new Bin());
  private rng = new Rng(0);
  constructor(
    private seed: number,
    private rate: number,
  ) {}
  bin(type: number, second: number) {
    const b = this.bins[type * 3 + (second % 3)];
    if (b.key === second) return b;
    const r = this.rng;
    r.reset(hash(this.seed, FIRE_BASE + FIRE_CODES.tick + type, second));
    let n = 0;
    for (
      let product = 1 - r.uniform();
      product > cutoff[type];
      product *= 1 - r.uniform()
    )
      n++;
    b.count = Math.min(256, n);
    b.key = second;
    b.cursor = 0;
    for (let i = 0; i < b.count; i++) {
      const frame = second * this.rate + Math.floor(r.uniform() * this.rate);
      let j = i;
      while (j && b.frames[j - 1] > frame) {
        b.frames[j] = b.frames[j - 1];
        j--;
      }
      b.frames[j] = frame;
    }
    for (let i = 0; i < b.count * 4; i++) b.uniforms[i] = r.uniform();
    return b;
  }
}
