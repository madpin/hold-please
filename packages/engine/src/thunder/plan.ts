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

  private x = 0;
  private y = 0;
  private dx = 0;
  private dy = 0;
  private total = 0;

  private advance(
    rng: Rng,
    ux: number,
    uy: number,
    size: number,
    weight: number,
    main: boolean,
  ) {
    const angle = 2 * Math.PI * rng.uniform();
    this.dx = 0.75 * this.dx + (main ? 0.15 * ux : 0) + 0.25 * cos(angle);
    this.dy = 0.75 * this.dy + (main ? 0.15 * uy : 0) + 0.25 * sin(angle);
    const norm = Math.sqrt(this.dx * this.dx + this.dy * this.dy);
    this.dx /= norm;
    this.dy /= norm;
    const mx = this.x + 0.5 * size * this.dx,
      my = this.y + 0.5 * size * this.dy;
    const r = Math.sqrt(mx * mx + my * my);
    this.x += size * this.dx;
    this.y += size * this.dy;
    const z =
      Math.sqrt(3) *
      (rng.uniform() + rng.uniform() + rng.uniform() + rng.uniform() - 2);
    const e = size * weight * Math.max(0.1, 1 + 0.6 * z);
    this.min = Math.min(this.min, r);
    this.max = Math.max(this.max, r);
    this.total += e;
    this.energy[this.count] = e;
    this.radius[this.count++] = r;
  }

  build(rng: Rng, distance: number, length: number, c: number, roll: number) {
    this.count = 0;
    this.min = Infinity;
    this.max = 0;
    this.theta = (rng.uniform() * Math.PI) / 2;
    const ux = cos(this.theta);
    const uy = sin(this.theta) * (rng.uniform() < 0.5 ? -1 : 1);
    const n = 40 + Math.floor(81 * rng.uniform());
    const step = (1.25 * length) / n;
    this.x = distance;
    this.y = 0;
    this.dx = ux;
    this.dy = uy;
    this.total = 0;
    let branches = 0;
    for (let i = 0; i < n; i++) {
      this.advance(rng, ux, uy, step, i < n / 5 ? 2 : 1, true);
      if (branches < 6 && rng.uniform() < 0.05) {
        branches++;
        const px = this.x,
          py = this.y,
          vx = this.dx,
          vy = this.dy;
        const angle = 2 * Math.PI * rng.uniform();
        this.dx += 0.9 * cos(angle);
        this.dy += 0.9 * sin(angle);
        const norm = Math.sqrt(this.dx * this.dx + this.dy * this.dy);
        this.dx /= norm;
        this.dy /= norm;
        const count = 3 + Math.floor(10 * rng.uniform());
        for (let j = 0; j < count; j++)
          this.advance(rng, ux, uy, step * 0.7, 0.35, false);
        this.x = px;
        this.y = py;
        this.dx = vx;
        this.dy = vy;
      }
    }
    for (let k = 0; k < this.count; k++) {
      const delta = this.radius[k] - this.min;
      this.energy[k] /= this.total;
      this.arrival[k] = delta / c;
      this.amplitude[k] =
        ((Math.sqrt(this.energy[k]) * this.min) / this.radius[k]) *
        exp2(-delta / 6000);
    }
    this.duration = Math.min(40, (this.max - this.min) / c + 1.5 * roll);
  }
}
