// Cast-iron plate modes, damped sauna stone tinks, and longer forge anvil modes.
import type { FireParams } from "../../../scene/src";
import { cos, exp2, LN2, sin } from "../dsp/math";
import { hash, Rng } from "../dsp/rng";
import type { Quality } from "./drive";
import { FIRE_BASE, FIRE_CODES } from "./ids";

type Housing = FireParams["fire"]["housing"];
// Modes are ordered by salience so the four-mode bank retains a bright partial.
const plate = {
  hz: [108, 217, 386, 756, 157, 491, 904, 1114],
  t60: [0.94, 0.79, 0.71, 0.49, 0.88, 0.62, 0.44, 0.38],
  weight: [0.43, 0.31, 0.23, 0.15, 0.23, 0.17, 0.12, 0.09],
};
const stones = {
  hz: [92, 176, 322, 623, 138, 442, 827, 1028],
  t60: [0.61, 0.49, 0.42, 0.34, 0.54, 0.37, 0.31, 0.3],
  weight: [0.41, 0.27, 0.22, 0.21, 0.21, 0.18, 0.18, 0.16],
};
const anvil = {
  hz: [117, 271, 478, 829, 191, 573, 1019, 1143],
  t60: [1.5, 1.37, 1.2, 1.03, 1.42, 1.15, 0.91, 0.85],
  weight: [0.43, 0.32, 0.25, 0.21, 0.23, 0.2, 0.18, 0.16],
};

export class ModalBank {
  readonly count: number;
  readonly frequencies = new Float64Array(8);
  active = false;
  private profile?: typeof plate;
  private readonly detune = new Float64Array(8);
  private readonly feedback = new Float64Array(8);
  private readonly loss = new Float64Array(8);
  private readonly feed = new Float64Array(8);
  private readonly inverseSine = new Float64Array(8);
  private readonly current = new Float64Array(8);
  private readonly previous = new Float64Array(8);

  constructor(
    private readonly rate: number,
    quality: Quality,
    seed: number,
  ) {
    this.count = 4 * quality;
    const rng = new Rng(hash(seed, FIRE_BASE + FIRE_CODES.modal, 0));
    for (let m = 0; m < this.count; m++)
      this.detune[m] = exp2(
        0.018 * Math.max(-2.5, Math.min(2.5, rng.normal())),
      );
    this.configure("stove");
  }

  configure(housing: Housing) {
    const profile =
      housing === "forge" ? anvil : housing === "sauna" ? stones : plate;
    if (profile === this.profile) return;
    this.profile = profile;
    for (let m = 0; m < this.count; m++) {
      // Preserve oscillator phase and amplitude when a live housing edit retunes the plate.
      const y = this.current[m];
      const quadrature =
        (this.loss[m] * this.previous[m] - 0.5 * this.feedback[m] * y) *
        this.inverseSine[m];
      const hz = profile.hz[m] * this.detune[m];
      this.frequencies[m] = hz;
      const w = (2 * Math.PI * hz) / this.rate;
      const r = exp2((-Math.LN10 * 3) / (LN2 * this.rate * profile.t60[m]));
      const sine = sin(w);
      this.feedback[m] = 2 * r * cos(w);
      this.loss[m] = r * r;
      this.feed[m] = r * sine * profile.weight[m];
      this.inverseSine[m] = 1 / (r * sine);
      this.previous[m] =
        (quadrature * r * sine + 0.5 * this.feedback[m] * y) / this.loss[m];
    }
  }

  clear() {
    this.active = false;
    this.current.fill(0);
    this.previous.fill(0);
  }

  excite(amp: number) {
    if (!amp || !this.count) return;
    for (let m = 0; m < this.count; m++)
      this.previous[m] -= (amp * this.feed[m]) / this.loss[m];
    this.active = true;
  }

  render(
    output: Float64Array,
    from: number,
    to: number,
    impulses?: Float64Array,
  ) {
    if ((!this.active && !impulses) || from >= to) return;
    // Both quality tiers use groups of four. Independent recurrences share an
    // output write and keep the CPU busy through the feedback latency.
    for (let m = 0; m < this.count; m += 4) {
      const a0 = this.feedback[m],
        a1 = this.feedback[m + 1],
        a2 = this.feedback[m + 2],
        a3 = this.feedback[m + 3];
      const b0 = this.loss[m],
        b1 = this.loss[m + 1],
        b2 = this.loss[m + 2],
        b3 = this.loss[m + 3];
      let y0 = this.current[m],
        y1 = this.current[m + 1],
        y2 = this.current[m + 2],
        y3 = this.current[m + 3];
      let z0 = this.previous[m],
        z1 = this.previous[m + 1],
        z2 = this.previous[m + 2],
        z3 = this.previous[m + 3];
      if (impulses) {
        const f0 = this.feed[m],
          f1 = this.feed[m + 1],
          f2 = this.feed[m + 2],
          f3 = this.feed[m + 3];
        for (let i = from; i < to; i++) {
          const x = impulses[i];
          const n0 = a0 * y0 - b0 * z0 + f0 * x,
            n1 = a1 * y1 - b1 * z1 + f1 * x,
            n2 = a2 * y2 - b2 * z2 + f2 * x,
            n3 = a3 * y3 - b3 * z3 + f3 * x;
          output[i] += n0 + n1 + n2 + n3;
          z0 = y0;
          y0 = n0;
          z1 = y1;
          y1 = n1;
          z2 = y2;
          y2 = n2;
          z3 = y3;
          y3 = n3;
        }
      } else {
        for (let i = from; i < to; i++) {
          const n0 = a0 * y0 - b0 * z0,
            n1 = a1 * y1 - b1 * z1,
            n2 = a2 * y2 - b2 * z2,
            n3 = a3 * y3 - b3 * z3;
          output[i] += n0 + n1 + n2 + n3;
          z0 = y0;
          y0 = n0;
          z1 = y1;
          y1 = n1;
          z2 = y2;
          y2 = n2;
          z3 = y3;
          y3 = n3;
        }
      }
      this.current[m] = y0;
      this.current[m + 1] = y1;
      this.current[m + 2] = y2;
      this.current[m + 3] = y3;
      this.previous[m] = z0;
      this.previous[m + 1] = z1;
      this.previous[m + 2] = z2;
      this.previous[m + 3] = z3;
    }
    let ringing = false;
    for (let m = 0; m < this.count; m++) {
      const y = this.current[m];
      // Recover the quadrature component to distinguish quiet tails from zero crossings.
      const quadrature =
        (this.loss[m] * this.previous[m] - 0.5 * this.feedback[m] * y) *
        this.inverseSine[m];
      if (y * y + quadrature * quadrature > 1e-14) {
        ringing = true;
        break;
      }
    }
    if (ringing) this.active = true;
    else this.clear();
  }
}
