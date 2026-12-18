// Housing transmission for hiss and transients, and low-body coupling.
import { exp2, LN2 } from "../dsp/math";
import type { FireDrive } from "./drive";
import {
  BODY_BOOST,
  HOUSING_CUTOFF,
  METAL_COUPLING,
  RAIN_DUCK_DB,
} from "./trims";
export class Housing {
  private readonly pole: number;
  private readonly state = new Float64Array(2);
  enclosure = 0;
  bodyGain = 1;
  airGain = 1;
  constructor(rate: number) {
    this.pole = 1 - exp2((-2 * Math.PI * HOUSING_CUTOFF) / (LN2 * rate));
  }
  configure(d: FireDrive) {
    this.enclosure = d.d.enclosure;
    this.bodyGain =
      1 + BODY_BOOST * this.enclosure + METAL_COUPLING * d.d.metal;
    this.airGain = exp2((RAIN_DUCK_DB * d.rain.level) / 6.020599913279624);
  }
  filter(channel: number, input: number) {
    const s =
      this.state[channel] +
      this.pole * (input - this.state[channel]) +
      1e-20 -
      1e-20;
    this.state[channel] = s;
    return input + this.enclosure * (s - input);
  }
  reset() {
    this.state.fill(0);
  }
}
