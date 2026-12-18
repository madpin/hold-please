// Poker impact, metal partials, and short clusters of iron ticks.
import { cos, exp2, LN2, sin } from "../../dsp/math";
import type { Rng } from "../../dsp/rng";
import { BLOCK } from "../trims";

const silence = new Float32Array(BLOCK);

function addMode(
  pcm: Float32Array,
  rate: number,
  hz: number,
  tau: number,
  gain: number,
) {
  const w = 2 * Math.PI * Math.min(0.45, hz / rate);
  const decay = exp2(-1 / (LN2 * rate * tau));
  const feedback = 2 * decay * cos(w);
  const loss = decay * decay;
  let previous = (-gain * sin(w)) / decay;
  let current = 0;
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] += current;
    const next = feedback * current - loss * previous;
    previous = current;
    current = next;
  }
}

export class IronTicks {
  private readonly tones: Float32Array[] = [];
  private startFrame = 0;
  private spacing = 0;
  private count = 0;
  private index = 0;
  private next = Infinity;
  private onset = -Infinity;
  private tone = 0;
  private gain = 0;

  constructor(
    private readonly rate: number,
    private readonly rng: Rng,
  ) {
    for (let i = 0; i < 4; i++) {
      const pcm = new Float32Array(Math.ceil(0.014 * rate));
      addMode(pcm, rate, 1100 + i * 780 + 240 * rng.uniform(), 0.0016, 1);
      this.tones.push(pcm);
    }
  }

  start(frame: number, seconds: number, min: number, max: number) {
    this.startFrame = frame;
    this.count = min + Math.floor(this.rng.uniform() * (max + 1 - min));
    this.spacing = (seconds * this.rate) / this.count;
    this.index = 0;
    this.next = frame + Math.floor(this.spacing * this.rng.uniform());
    this.onset = -Infinity;
  }

  sample(frame: number) {
    if (frame >= this.next) {
      this.onset = frame;
      this.tone = this.rng.uint32() & 3;
      this.gain = 0.2 + 0.65 * this.rng.uniform();
      this.index++;
      this.next =
        this.index === this.count
          ? Infinity
          : this.startFrame +
            Math.floor(this.spacing * (this.index + this.rng.uniform()));
    }
    const age = frame - this.onset;
    const tone = this.tones[this.tone];
    return age < tone.length ? this.gain * tone[age] : 0;
  }
}

// Render-time playback only reads the struck modes and their associated tick cluster.
export class ImpactBank {
  end = 0;
  protected startFrame = 0;
  protected readonly sounds: Float32Array[] = [];
  private pcm: Float32Array = new Float32Array(0);

  constructor(protected readonly rng: Rng) {}

  start(frame: number) {
    this.pcm = this.sounds[this.rng.uint32() % this.sounds.length];
    this.startFrame = frame;
    this.end = frame + this.pcm.length;
  }

  samples: Float32Array = silence;
  offset = 0;

  // Return a contiguous PCM or silence span for a caller-owned mix loop.
  span(frame: number) {
    if (frame >= this.startFrame && frame < this.end) {
      this.samples = this.pcm;
      this.offset = frame - this.startFrame;
      return this.end - frame;
    }
    this.samples = silence;
    this.offset = 0;
    return frame < this.startFrame
      ? Math.min(BLOCK, this.startFrame - frame)
      : BLOCK;
  }
}

export class Poker extends ImpactBank {
  constructor(rate: number, rng: Rng) {
    super(rng);
    const ticks = new IronTicks(rate, rng);
    for (let variation = 0; variation < 4; variation++) {
      const strike = new Float32Array(Math.ceil(rate * 0.55));
      addMode(strike, rate, 65 + 45 * rng.uniform(), 0.065, 1.6);
      addMode(strike, rate, 1100 + 300 * rng.uniform(), 0.09, 1.3);
      addMode(strike, rate, 2300 + 300 * rng.uniform(), 0.065, 0.65);
      addMode(strike, rate, 3500 + 460 * rng.uniform(), 0.033, 0.35);
      ticks.start(0, 0.3, 20, 60);
      for (let i = 0; i < strike.length; i++) strike[i] += ticks.sample(i);
      this.sounds.push(strike);
    }
  }
}
