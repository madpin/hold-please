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
    this.clear();
    for (let m = 0; m < this.count; m++) {
      const hz = profile.hz[m] * this.detune[m];
      this.frequencies[m] = hz;
      const w = (2 * Math.PI * hz) / this.rate;
      const r = exp2((-Math.LN10 * 3) / (LN2 * this.rate * profile.t60[m]));
      const sine = sin(w);
      this.feedback[m] = 2 * r * cos(w);
      this.loss[m] = r * r;
      this.feed[m] = r * sine * profile.weight[m];
      this.inverseSine[m] = 1 / (r * sine);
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
    let ringing = false;
    for (let m = 0; m < this.count; m++) {
      const a = this.feedback[m],
        b = this.loss[m],
        feed = this.feed[m];
      let y = this.current[m],
        z = this.previous[m];
      if (impulses) {
        for (let i = from; i < to; i++) {
          const next = a * y - b * z + impulses[i] * feed;
          output[i] += next;
          z = y;
          y = next;
        }
      } else {
        for (let i = from; i < to; i++) {
          const next = a * y - b * z;
          output[i] += next;
          z = y;
          y = next;
        }
      }
      this.current[m] = y;
      this.previous[m] = z;
      // Recover the quadrature component to distinguish quiet tails from zero crossings.
      const quadrature = (b * z - 0.5 * a * y) * this.inverseSine[m];
      if (y * y + quadrature * quadrature > 1e-14) ringing = true;
    }
    if (ringing) this.active = true;
    else this.clear();
  }
}
