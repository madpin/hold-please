// Seeded lightning channel geometry and acoustic arrivals.
import { cos, exp2, sin } from "../dsp/math";
import type { Rng } from "../dsp/rng";

export class ThunderPlan {
  readonly energy = new Float64Array(192);
  readonly radius = new Float64Array(192);
  readonly arrival = new Float64Array(192);
  readonly amplitude = new Float64Array(192);
  count = 0;
  theta = 0;
  min = Infinity;
  max = 0;
  duration = 0;

  build(rng: Rng, distance: number, length: number, c: number, roll: number) {
    this.count = 0;
    this.min = Infinity;
    this.max = 0;
    this.theta = (rng.uniform() * Math.PI) / 2;
    const ux = cos(this.theta);
    const uy = sin(this.theta) * (rng.uniform() < 0.5 ? -1 : 1);
    const n = 40 + Math.floor(81 * rng.uniform());
    const step = (1.25 * length) / n;
    let x = distance,
      y = 0,
      dx = ux,
      dy = uy,
      total = 0,
      branches = 0;
    const advance = (size: number, weight: number, main: boolean) => {
      const angle = 2 * Math.PI * rng.uniform();
      dx = 0.75 * dx + (main ? 0.15 * ux : 0) + 0.25 * cos(angle);
      dy = 0.75 * dy + (main ? 0.15 * uy : 0) + 0.25 * sin(angle);
      const norm = Math.sqrt(dx * dx + dy * dy);
      dx /= norm;
      dy /= norm;
      const mx = x + 0.5 * size * dx,
        my = y + 0.5 * size * dy;
      const r = Math.sqrt(mx * mx + my * my);
      x += size * dx;
      y += size * dy;
      const z =
        Math.sqrt(3) *
        (rng.uniform() + rng.uniform() + rng.uniform() + rng.uniform() - 2);
      const e = size * weight * Math.max(0.1, 1 + 0.6 * z);
      this.min = Math.min(this.min, r);
      this.max = Math.max(this.max, r);
      total += e;
      this.energy[this.count] = e;
      this.radius[this.count++] = r;
    };
    for (let i = 0; i < n; i++) {
      advance(step, i < n / 5 ? 2 : 1, true);
      if (branches < 6 && rng.uniform() < 0.05) {
        branches++;
        const px = x,
          py = y,
          vx = dx,
          vy = dy;
        const angle = 2 * Math.PI * rng.uniform();
        dx += 0.9 * cos(angle);
        dy += 0.9 * sin(angle);
        const norm = Math.sqrt(dx * dx + dy * dy);
        dx /= norm;
        dy /= norm;
        const count = 3 + Math.floor(10 * rng.uniform());
        for (let j = 0; j < count; j++) advance(step * 0.7, 0.35, false);
        x = px;
        y = py;
        dx = vx;
        dy = vy;
      }
    }
    for (let k = 0; k < this.count; k++) {
      const delta = this.radius[k] - this.min;
      this.energy[k] /= total;
      this.arrival[k] = delta / c;
      this.amplitude[k] =
        ((Math.sqrt(this.energy[k]) * this.min) / this.radius[k]) *
        exp2(-delta / 6000);
    }
    this.duration = Math.min(40, (this.max - this.min) / c + 1.5 * roll);
  }
}
