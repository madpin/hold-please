// Transient noise and resonant components of a single close impact.
import { Biquad } from "../dsp/biquad";
import { exp2, LN2, sin } from "../dsp/math";
import type { Rng } from "../dsp/rng";
import { DROP_TRIM } from "../gain-staging";
import { Asphalt, Ground, impact, Plants, Water } from "./physics";

export class DropVoice {
  private readonly strike = new Biquad();
  private readonly splash = new Biquad();
  private readonly high = new Biquad();
  private click = 0;
  private tail = 0;
  private clickDecay = 0;
  private tailDecay = 0;
  private phase = 0;
  private step = 0;
  private acceleration = 0;
  remaining = 0;
  surface = Ground;
  left = 0;
  right = 0;

  constructor(
    private rate: number,
    private rng: Rng,
  ) {
    this.high.configure("highpass", rate, 1500);
  }

  startBubble(radiusMeters: number) {
    this.surface = Water;
    this.click = 0;
    this.tail = 1;
    const f = 3.26 / radiusMeters;
    const damping = f * (0.043 + 0.0014 * Math.sqrt(f));
    const omega = (2 * Math.PI * f) / this.rate;
    this.acceleration = (0.2 * omega * damping) / this.rate;
    this.step = omega + this.acceleration / 2;
    this.phase = 0;
    this.tailDecay = exp2(-damping / (LN2 * this.rate));
    return 1 / damping;
  }

  start(surface: number, d: number, gain: number, pan: number, wet: number) {
    this.surface = surface;
    const amp = ((DROP_TRIM * impact(d)) / 16.5) * gain;
    this.left = amp * Math.sqrt((1 - pan) / 2);
    this.right = amp * Math.sqrt((1 + pan) / 2);
    this.strike.reset();
    this.splash.reset();
    this.high.reset();
    const rng = this.rng;
    let clickTime = 0.001 + 0.001 * rng.uniform();
    let tailTime = 0;
    this.click = 1;
    this.tail = 0;
    this.phase = 0;
    this.acceleration = 0;
    if (surface === Plants) {
      this.strike.configure(
        "bandpass",
        this.rate,
        1500 + 3500 * rng.uniform(),
        1 + rng.uniform(),
      );
      clickTime = 0.006 + 0.014 * rng.uniform();
      tailTime = 0.03 + 0.03 * rng.uniform();
      this.step = (2 * Math.PI * (300 + 600 * rng.uniform())) / this.rate;
      this.tail = 0.38;
    } else if (surface === Asphalt) {
      this.strike.configure("bandpass", this.rate, 9000 - 5000 * wet, 1);
      this.splash.configure(
        "bandpass",
        this.rate,
        3000 + 5000 * rng.uniform(),
        1,
      );
      clickTime = 0.0002 + 0.0004 * rng.uniform();
      tailTime = 0.008 + 0.017 * rng.uniform();
      this.tail = 0.2 + 0.8 * wet;
    } else {
      this.strike.configure(
        "bandpass",
        this.rate,
        2000 + 4000 * rng.uniform(),
        1.4,
      );
      if (surface === Ground) {
        this.splash.configure("lowpass", this.rate, 500 + 700 * rng.uniform());
        tailTime = 0.015;
        this.tail = 1;
      } else if (
        rng.uniform() < ((d >= 0.8 && d <= 1.2) || d > 2.2 ? 0.55 : 0.12)
      ) {
        tailTime = this.startBubble((0.25 + 1.15 * rng.uniform()) / 1000);
        this.click = 1;
        this.tail = 0.8;
      }
    }
    this.clickDecay = exp2(-1 / (LN2 * this.rate * clickTime));
    if (surface !== Water)
      this.tailDecay = exp2(-1 / (LN2 * this.rate * tailTime));
    this.remaining = Math.ceil(7 * this.rate * Math.max(clickTime, tailTime));
  }

  next() {
    const noise = 2 * this.rng.uniform() - 1;
    const surface = this.surface;
    let sample =
      this.click *
      this.strike.next(surface === Asphalt ? this.high.next(noise) : noise);
    this.click *= this.clickDecay;
    if (this.tail !== 0) {
      if (surface === Plants || surface === Water) {
        sample += this.tail * sin(this.phase);
        this.phase += this.step;
        if (surface === Water) this.step += this.acceleration;
      } else {
        sample += this.tail * this.splash.next(noise);
      }
      this.tail *= this.tailDecay;
    }
    this.remaining--;
    return sample;
  }
}
