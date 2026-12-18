// Far-rain field: smooth air absorption, a two-part rain cell with slow drift,
// 60-600 Hz roughness and a frequency-dependent side image. All of it is
// bypassed up to about 100 m, so near rain stays as it was.
import { Biquad } from "./dsp/biquad";
import { exp2, pow } from "./dsp/math";
import { white } from "./dsp/noise";
import { Rng } from "./dsp/rng";

const TWO_PI = 6.283185307179586;
const LOG2E = Math.LOG2E;
const DB_TO_OCTAVES = 0.16609640474436813;
const BLOCK = 128;
// Roughness band scale: 60-600 Hz keeps the kurtosis while the 400 ms loudness stays steady.
const B = 3;

export class OnePole {
  private y = 0;
  private a = 1;
  configure(rate: number, fc: number): void {
    this.a = 1 - exp2((-TWO_PI * Math.min(fc, 0.45 * rate) * LOG2E) / rate);
  }
  next(x: number): number {
    this.y += this.a * (x - this.y);
    return this.y;
  }
}

/** Two cascaded one-poles: f² absorption below the corner, like air at long range. */
export class AirTilt {
  private readonly p1 = new OnePole();
  private readonly p2 = new OnePole();
  configure(rate: number, fc: number): void {
    this.p1.configure(rate, fc);
    this.p2.configure(rate, fc);
  }
  next(x: number): number {
    return this.p2.next(this.p1.next(x));
  }
}

/** Octaves beyond 100 m for a distance slider position (m = 2·400^x). */
export function octavesBeyond100(x: number): number {
  return Math.max(0, 8.643856189774723 * (x - 0.6529302));
}

/** Corner (Hz) of the near-part air tilt `t` octaves beyond 100 m. */
export function tiltCorner(t: number, scale = 1): number {
  return scale / (0.085e-3 * pow(t, 1.45));
}

export class FarField {
  private active = false;
  private readonly near = new AirTilt();
  private readonly far = new AirTilt();
  // The level reference follows the user's base distance, not the director's modulation.
  private readonly refNear = new AirTilt();
  private readonly refFar = new AirTilt();
  private shared = true;
  private readonly shelfHigh = new Biquad();
  private shelves = false;
  private gNear = 1;
  private gFar = 1;
  private stepNear = 0;
  private stepFar = 0;
  private driftNear = [0, 0];
  private driftFar = [0, 0];
  private depthDb = 0;
  private rough = 0;
  private norm = 1;
  // Loudness keeper: the drift and roughness may move spectrum and texture, never the
  // K-weighted level, so the output follows the undrifted mix's weighted power.
  private readonly lpRef = new OnePole();
  private readonly lpOut = new OnePole();
  private readonly powAlpha: number;
  private pRef = 0;
  private pOut = 0;
  private keep = 1;
  private keepStep = 0;
  private readonly slow: number[];
  private readonly innovation: number[];
  private readonly chains: OnePole[][];
  private readonly modScale: number;

  constructor(
    private readonly rate: number,
    private readonly noise: Rng,
    private readonly drift: Rng,
    private readonly rich: boolean,
    private readonly side: boolean,
  ) {
    const blockRate = rate / BLOCK;
    this.lpRef.configure(rate, 1500);
    this.lpOut.configure(rate, 1500);
    this.powAlpha = 1 - exp2((-LOG2E * TWO_PI * 1.5) / rate);
    const poles = [0.04, 0.35].map((hz) =>
      exp2((-TWO_PI * hz * LOG2E) / blockRate),
    );
    this.slow = poles;
    this.innovation = poles.map((p) => Math.sqrt(1 - p * p));
    this.chains = [this.makeChain(), this.makeChain()];
    // First-order modulators leave a white-ish tail that the exp turns into an HF floor,
    // so two more poles roll the 60-600 Hz band off steeply; scale from a seeded run.
    const probe = new Rng(7);
    const chain = this.makeChain();
    let sum = 0;
    const count = 40000;
    for (let i = 0; i < count; i++) {
      const v = this.modulate(chain, white(probe));
      if (i > 4000) sum += v * v;
    }
    this.modScale = 1 / Math.sqrt(sum / (count - 4001));
  }

  private makeChain(): OnePole[] {
    const poles = [new OnePole(), new OnePole(), new OnePole(), new OnePole()];
    poles[0].configure(this.rate, 200 * B);
    poles[1].configure(this.rate, 20 * B);
    poles[2].configure(this.rate, 300 * B);
    poles[3].configure(this.rate, 300 * B);
    return poles;
  }

  private modulate(c: OnePole[], n: number): number {
    return c[3].next(c[2].next(c[0].next(n) - c[1].next(n)));
  }

  /**
   * Per block: `t` octaves beyond 100 m (director-modulated), `base` the same for the
   * user's own distance (it sets the level), stereo shaping `s` in 0..1.
   */
  block(t: number, base: number, s: number): void {
    this.active = t > 0.002 || base > 0.002;
    if (this.active) {
      const fc = tiltCorner(Math.max(t, 1e-4));
      this.near.configure(this.rate, fc);
      this.far.configure(this.rate, fc * 0.5);
      this.shared = Math.abs(t - base) < 1e-6;
      if (!this.shared && this.rich) {
        const fb = tiltCorner(Math.max(base, 1e-4));
        this.refNear.configure(this.rate, fb);
        this.refFar.configure(this.rate, fb * 0.5);
      }
    }
    if (!this.rich) return;
    this.depthDb = 2.8 * Math.min(1, t / 2);
    this.rough = 0.85 * Math.min(1, t / 0.5);
    this.norm = exp2(-this.rough * this.rough * LOG2E);
    const next = (state: number[]) => {
      for (let i = 0; i < 2; i++)
        state[i] =
          this.slow[i] * state[i] +
          this.innovation[i] * 1.7320508075688772 * white(this.drift);
      return this.depthDb * (0.75 * state[0] + 0.65 * state[1]);
    };
    // The edge drifts toward or away from the listener: the near part gains while the
    // far part loses (power-complementary below 1 kHz, where both pass), so the
    // spectrum moves but loudness stays steady.
    const common = next(this.driftNear);
    const apart = 0.25 * next(this.driftFar);
    const near = exp2((common + apart) * DB_TO_OCTAVES);
    const far = exp2((-1.5 * common + apart) * DB_TO_OCTAVES);
    const target = Math.min(
      3,
      Math.max(0.33, Math.sqrt((this.pRef + 1e-12) / (this.pOut + 1e-12))),
    );
    this.keepStep = (target - this.keep) / BLOCK;
    this.stepNear = (near - this.gNear) / BLOCK;
    this.stepFar = (far - this.gFar) / BLOCK;
    if (this.side) {
      this.shelves = s > 0.01;
      if (this.shelves) {
        this.shelfHigh.configure(
          "highshelf",
          this.rate,
          1300,
          undefined,
          2.5 * s,
        );
      }
    }
  }

  next(x: number): number {
    let y = x;
    if (this.active) {
      const near = this.near.next(x);
      if (this.rich) {
        const far = this.far.next(x);
        this.gNear += this.stepNear;
        this.gFar += this.stepFar;
        const nNear = white(this.noise);
        const nFar = white(this.noise);
        const rn =
          this.rough *
          this.modScale *
          LOG2E *
          this.modulate(this.chains[0], nNear);
        const rf =
          this.rough *
          this.modScale *
          LOG2E *
          this.modulate(this.chains[1], nFar);
        const modNear = exp2(rn) * this.norm;
        const modFar = exp2(rf) * this.norm;
        y = 0.6 * this.gNear * modNear * near + 0.4 * this.gFar * modFar * far;
        const ref = this.shared
          ? 0.6 * near + 0.4 * far
          : 0.6 * this.refNear.next(x) + 0.4 * this.refFar.next(x);
        const wr = ref + 0.58 * (ref - this.lpRef.next(ref));
        const wo = y + 0.58 * (y - this.lpOut.next(y));
        this.pRef += this.powAlpha * (wr * wr - this.pRef);
        this.pOut += this.powAlpha * (wo * wo - this.pOut);
        this.keep += this.keepStep;
        y *= this.keep;
      } else y = near;
    }
    return this.shelves ? this.shelfHigh.next(y) : y;
  }
}
