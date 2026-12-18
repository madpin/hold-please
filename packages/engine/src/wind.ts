// Wind noise, resonances, leaf rustle and gust envelopes.
import type { GustCandidate, Scene } from "../../scene/src/index";
import { Biquad } from "./dsp/biquad";
import { exp2 } from "./dsp/math";
import { Pink, ShotNoise, white } from "./dsp/noise";
import { hash, Rng } from "./dsp/rng";

const LOG2E = Math.LOG2E;

import type { EventRing } from "./events";

type WindPatch = {
  wind?: Partial<Scene["wind"]>;
  director?: { windCoupling?: number };
  surfaces?: { plants?: number };
};

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

function setting(value: number | undefined, previous: number, min = 0): number {
  return value !== undefined && Number.isFinite(value)
    ? clamp(value, min)
    : previous;
}

export class WindBus {
  private readonly noise: Rng;
  private readonly walk: Rng;
  private readonly candidates: Rng;
  private readonly gate: ShotNoise;
  private readonly pink = new Pink();
  private readonly band = new Biquad();
  private readonly air = new Biquad();
  private readonly leaves = new Biquad();
  private readonly lowHowl = new Biquad();
  private readonly highHowl = new Biquad();
  private readonly envelopes = Array.from({ length: 16 }, () => ({
    start: 0,
    rise: 0,
    fall: 0,
    amp: 0,
  }));
  private active = 0;
  private nextCandidate: number;
  private nextWalk = 0;
  private lowCenter = 550;
  private highCenter = 950;
  private speed = 0.2;
  private direction = 0;
  private gustiness = 0.4;
  private howl = 0.1;
  private rustle = 0.3;
  private plants = 0.4;
  private coupling = 0.5;
  private howlGain = 0;
  private leafGain = 0;
  private gain = 0;
  private gainTarget = 0;
  private readonly gainAlpha: number;
  private howlStep = 0;
  private leafStep = 0;
  private previousRustle = 0;
  private gateRate = 0;
  private gateStep = 0;
  private gateLevel = 0;
  private readonly gateAlpha: number;
  frequency = 120;
  q = 0.7;
  gust = 0;
  u = 0;
  get baseSpeed(): number {
    return this.speed;
  }
  bedPan = 0;

  constructor(
    private readonly rate: number,
    seed: number,
    private readonly events: EventRing,
  ) {
    this.noise = new Rng(hash(seed, 13, 0));
    this.walk = new Rng(hash(seed, 13, 1));
    this.candidates = new Rng(hash(seed, 13, 2));
    this.gate = new ShotNoise(new Rng(hash(seed, 13, 3)), rate);
    this.gate.configure(0, 0.045, 2);
    this.gainAlpha = 1 / (0.005 * rate + 1);
    this.nextCandidate = this.candidates.exponential(12 * rate);
    // A 3 ms attack: the shot gate's instant jump was a broadband click, about 1.6 per second.
    this.gateAlpha = 1 - exp2(-LOG2E / (0.003 * rate));
    this.air.configure("lowpass", rate, 1500);
    this.leaves.configure("highpass", rate, 2000);
  }

  configure(patch: WindPatch): void {
    this.speed = setting(patch.wind?.speed, this.speed);
    this.direction = setting(patch.wind?.direction, this.direction, -1);
    this.gustiness = setting(patch.wind?.gustiness, this.gustiness);
    this.howl = setting(patch.wind?.howl, this.howl);
    this.rustle = setting(patch.wind?.rustle, this.rustle);
    this.plants = setting(patch.surfaces?.plants, this.plants);
    this.coupling = setting(patch.director?.windCoupling, this.coupling);
  }

  offer(candidate: GustCandidate, frame: number, m: number) {
    if (candidate.u < clamp(0.6 * this.gustiness * m)) {
      this.envelope(
        frame,
        candidate.amp,
        candidate.rise * this.rate,
        candidate.fall * this.rate,
      );
    }
  }

  private envelope(frame: number, amp: number, rise: number, fall: number) {
    if (this.active === this.envelopes.length) return;
    const envelope = this.envelopes[this.active++];
    envelope.start = frame;
    envelope.amp = amp;
    envelope.rise = rise;
    envelope.fall = fall;
    this.events.emit("gust", frame);
  }

  block(
    frame: number,
    controlAlpha: number,
    cutoffAlpha: number,
    m = 1,
    gustCurve = 0.5,
    directed = false,
  ): void {
    while (this.nextCandidate <= frame) {
      const accepted =
        this.candidates.uniform() < clamp(0.6 * this.gustiness * m);
      const amp = 0.3 + 0.7 * this.candidates.uniform();
      const rise = this.rate * (1 + 2 * this.candidates.uniform());
      const fall = this.rate * (2 + 4 * this.candidates.uniform());
      if (!directed && accepted) this.envelope(frame, amp, rise, fall);
      this.nextCandidate += Math.max(
        1,
        this.candidates.exponential(12 * this.rate),
      );
    }
    let depth = 0.5 * gustCurve * this.gustiness;
    for (let i = this.active - 1; i >= 0; i--) {
      const envelope = this.envelopes[i];
      const age = frame - envelope.start;
      if (age < 0) continue;
      const shape = Math.min(
        age / envelope.rise,
        1 - (age - envelope.rise) / envelope.fall,
      );
      if (shape < 0) {
        this.envelopes[i] = this.envelopes[--this.active];
        this.envelopes[this.active] = envelope;
      } else {
        depth += envelope.amp * shape * shape * (3 - 2 * shape);
      }
    }
    const alpha = frame === 0 ? 1 : controlAlpha;
    this.gust += alpha * (clamp(depth) - this.gust);
    const mult = 1 + this.coupling * (m - 1);
    this.u +=
      alpha * (clamp(this.speed * mult * (0.4 + 0.6 * this.gust)) - this.u);
    this.bedPan += alpha * (0.3 * this.direction * this.u - this.bedPan);
    const howl = 2.5 * this.howl;
    const leaf = this.rustle * (0.3 + 0.7 * this.plants);
    const gate = (40 * this.u * this.u) / this.rate;
    if (frame === 0) {
      this.howlGain = howl;
      this.leafGain = leaf;
      this.gateRate = gate;
    }
    this.howlStep = (alpha * (howl - this.howlGain)) / 128;
    this.leafStep = (alpha * (leaf - this.leafGain)) / 128;
    this.gateStep = (gate - this.gateRate) / 128;
    this.frequency +=
      (frame === 0 ? 1 : cutoffAlpha) * (120 + 700 * this.u - this.frequency);
    this.q = 0.7 + 1.3 * this.u;
    if (frame === 0)
      this.band.configure("bandpass", this.rate, this.frequency, this.q);
    this.band.rampBandpass(this.rate, this.frequency, this.q, 128);
    if (frame >= this.nextWalk) {
      this.lowCenter = clamp(this.lowCenter + 2 * white(this.walk), 400, 800);
      this.highCenter = clamp(
        this.highCenter + 3 * white(this.walk),
        800,
        1200,
      );
      this.lowHowl.configure("bandpass", this.rate, this.lowCenter, 8);
      this.highHowl.configure("bandpass", this.rate, this.highCenter, 8);
      this.nextWalk = frame + this.rate * 0.04;
    }
    // Let gusts open the wind band while bounding their level modulation.
    const ceiling = this.speed * (0.46 + 0.26 * this.gustiness);
    this.gainTarget = 0.22 * clamp(this.u, 0.4 * this.speed, ceiling);
    if (frame === 0) this.gain = this.gainTarget;
  }

  next(): number {
    this.gain += this.gainAlpha * (this.gainTarget - this.gain);
    this.howlGain += this.howlStep;
    this.leafGain += this.leafStep;
    this.gateRate += this.gateStep;
    const w = white(this.noise);
    const p = this.pink.next(w);
    const body = this.air.next(this.band.nextRampedBandpass(p));
    const howl = this.lowHowl.nextBandpass(p) + this.highHowl.nextBandpass(p);
    // A 3 ms attack on the gate (its instant jump was a broadband click), then a
    // roll-off of the gated leaf noise toward Nyquist.
    this.gateLevel +=
      this.gateAlpha * (this.gate.next(this.gateRate) - this.gateLevel);
    const excitation = this.leaves.next(w) * this.gateLevel;
    const rustle = 0.5 * (excitation + this.previousRustle);
    this.previousRustle = excitation;
    return (
      this.gain *
      (body * (0.9 + 0.09 * body * body) +
        this.howlGain * howl +
        this.leafGain * rustle)
    );
  }
}
