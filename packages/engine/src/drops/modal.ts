// Seeded surface modes, impact excitation and shared stereo resonators.
import { Biquad } from "../dsp/biquad";
import { cos, exp2, log2, pow, sin } from "../dsp/math";
import { hash, Rng } from "../dsp/rng";
import { impact, modalSurfaces } from "./physics";

export { modalSurfaces };
export type ModalSurface = (typeof modalSurfaces)[number];
const plate = [
  [1, 1],
  [2, 1],
  [1, 2],
  [2, 2],
  [3, 1],
  [1, 3],
];
const trims = {
  window: 0.615,
  metal: 0.35,
  canvas: 0.735,
  umbrella: 0.88,
  wood: 0.965,
};

function logUniform(rng: Rng, low: number, high: number) {
  return low * exp2(rng.uniform() * log2(high / low));
}

function spaced(
  rng: Rng,
  count: number,
  low: number,
  high: number,
  gap: number,
) {
  const values: number[] = [];
  while (values.length < count) {
    const f = logUniform(rng, low, high);
    if (values.every((other) => Math.max(f, other) >= gap * Math.min(f, other)))
      values.push(f);
  }
  return values;
}

export function surfaceModes(name: ModalSurface, seed: number) {
  const rng = new Rng(hash(seed, 10, modalSurfaces.indexOf(name)));
  let frequencies: number[];
  if (name === "window") {
    const f11 = logUniform(rng, 400, 900);
    const aspect = 1.2 + 0.8 * rng.uniform();
    frequencies = plate
      .map(
        ([m, n]) => (f11 * (m * m + (n * aspect) ** 2)) / (1 + aspect * aspect),
      )
      .filter((f) => f <= 4000);
  } else if (name === "metal") frequencies = spaced(rng, 10, 200, 3500, 1.06);
  else if (name === "canvas") frequencies = spaced(rng, 4, 80, 400, 1.15);
  else if (name === "umbrella")
    frequencies = Array.from({ length: 3 }, () => 150 + 200 * rng.uniform());
  else frequencies = [90 + 90 * rng.uniform(), logUniform(rng, 200, 1200)];
  frequencies.sort((a, b) => a - b);
  const modes = frequencies.map((frequency, index) => {
    let tau: number;
    if (name === "window")
      tau = Math.max(0.02, Math.min(0.15, 0.12 * pow(800 / frequency, 0.8)));
    else if (name === "metal")
      tau = Math.max(0.08, Math.min(0.4, 0.4 * pow(300 / frequency, 0.6)));
    else if (name === "canvas") tau = 0.03 + 0.03 * rng.uniform();
    else if (name === "umbrella") tau = 0.008 + 0.012 * rng.uniform();
    else tau = index === 0 ? 0.025 : 0.01 + 0.015 * rng.uniform();
    return { frequency, tau, weight: 0.3 + 0.7 * rng.uniform() };
  });
  const norm = Math.sqrt(
    modes.reduce((sum, m) => sum + m.weight * m.weight, 0),
  );
  for (const m of modes) m.weight /= norm;
  return modes;
}

// Keep the rare large-diameter tail below the bank peak guide.
function bankOutput(x: number) {
  const magnitude = Math.abs(x);
  if (magnitude <= 0.16) return x;
  const excess = magnitude - 0.16;
  return Math.sign(x) * (0.16 + (0.09 * excess) / (0.09 + excess));
}

class Mode {
  private l1 = 0;
  private l2 = 0;
  private r1 = 0;
  private r2 = 0;
  private a1: number;
  private a2: number;
  private b: number;

  constructor(rate: number, frequency: number, tau: number, weight: number) {
    const w = (2 * Math.PI * frequency) / rate;
    const r = exp2(-Math.LOG2E / (tau * rate));
    this.a1 = 2 * r * cos(w);
    this.a2 = -r * r;
    this.b = 0.5 * weight * sin(w);
  }

  reset() {
    this.l1 = this.l2 = this.r1 = this.r2 = 0;
  }

  render(
    left: Float64Array,
    right: Float64Array,
    xl: Float64Array,
    xr: Float64Array,
    hits: Uint8Array,
    count: number,
  ) {
    let l1 = this.l1,
      l2 = this.l2,
      r1 = this.r1,
      r2 = this.r2;
    const { a1, a2, b } = this;
    if (!count && l1 === 0 && l2 === 0 && r1 === 0 && r2 === 0) return;
    let i = 0;
    for (let h = 0; h <= count; h++) {
      const end = h === count ? 128 : hits[h];
      for (; i + 1 < end; i += 2) {
        l2 = a1 * l1 + a2 * l2;
        r2 = a1 * r1 + a2 * r2;
        left[i] += l2;
        right[i] += r2;
        l1 = a1 * l2 + a2 * l1;
        r1 = a1 * r2 + a2 * r1;
        left[i + 1] += l1;
        right[i + 1] += r1;
      }
      while (i < end || (h < count && i === end)) {
        const l = a1 * l1 + a2 * l2 + b * xl[i];
        const r = a1 * r1 + a2 * r2 + b * xr[i];
        left[i] += l;
        right[i] += r;
        i++;
        l2 = l1;
        r2 = r1;
        l1 = l;
        r1 = r;
      }
    }
    this.l1 = Math.abs(l1) < 1e-30 ? 0 : l1;
    this.l2 = Math.abs(l2) < 1e-30 ? 0 : l2;
    this.r1 = Math.abs(r1) < 1e-30 ? 0 : r1;
    this.r2 = Math.abs(r2) < 1e-30 ? 0 : r2;
  }
}

export class ModalBank {
  private modes: Mode[];
  private outputL = new Float64Array(128);
  private outputR = new Float64Array(128);
  private marks: Rng;
  private noise: Rng;
  private split: number;
  private lowL = new Float64Array(128);
  private lowR = new Float64Array(128);
  private highL = new Float64Array(128);
  private highR = new Float64Array(128);
  private filter = new Biquad();
  private burstL: Float64Array;
  private burstR: Float64Array;
  private burstFrames: number;
  private decay: number;
  private remainder: number;
  private pos = 0;
  private envL = 0;
  private envR = 0;
  private flow = 0.5;
  private flowTarget = 0.5;
  private flowBlocks = 0;
  private flowAlpha: number;
  private active = false;
  private readonly hitOffsets = new Uint8Array(128);
  private hitCount = 0;

  constructor(
    private name: ModalSurface,
    private rate: number,
    seed: number,
  ) {
    const index = modalSurfaces.indexOf(name);
    this.marks = new Rng(hash(seed, 11, index));
    this.noise = new Rng(hash(seed, 12, index));
    this.modes = surfaceModes(name, seed).map(
      (m) => new Mode(rate, m.frequency, m.tau, m.weight),
    );
    this.split =
      name === "window" || name === "metal"
        ? Math.ceil(this.modes.length / 2)
        : this.modes.length;
    const duration =
      name === "window" ? 0.0003 : name === "umbrella" ? 0.003 : 0.006;
    this.burstFrames = Math.max(1, Math.round(duration * rate));
    this.burstL = new Float64Array(128 + this.burstFrames);
    this.burstR = new Float64Array(this.burstL.length);
    this.decay = exp2(-3 / this.burstFrames);
    this.remainder = 0.125;
    this.flowAlpha = 1 - exp2(-128 / (rate * 0.25));
    this.filter.configure(
      "bandpass",
      rate,
      name === "umbrella" ? 900 : Math.sqrt(2000 * 6000),
      name === "umbrella" ? 1.3 : Math.sqrt(2000 * 6000) / 4000,
    );
  }

  hit(offset: number, d: number, gain: number, pan: number) {
    const excitation =
      trims[this.name] *
      (impact(d) / 16.5) *
      gain *
      (0.8 + 0.4 * this.marks.uniform());
    const ceiling = this.name === "canvas" ? 0.55 : 2;
    const knee = 0.5 * ceiling;
    const excess = Math.max(0, excitation - knee);
    const amp = Math.min(excitation, knee) + excess / (1 + excess / knee);
    const p = Math.max(-1, Math.min(1, pan));
    const l = amp * Math.sqrt((1 - p) / 2),
      r = amp * Math.sqrt((1 + p) / 2);
    const grouped = this.split !== this.modes.length;
    const low = grouped ? 0.4 + 0.6 * this.marks.uniform() : 1;
    this.lowL[offset] += l * low;
    this.lowR[offset] += r * low;
    if (grouped) {
      const high = 0.4 + 0.6 * this.marks.uniform();
      this.highL[offset] += l * high;
      this.highR[offset] += r * high;
    }
    if (this.name !== "wood") {
      const start = (this.pos + offset) % this.burstL.length;
      const end = (start + this.burstFrames) % this.burstL.length;
      this.burstL[start] += l;
      this.burstR[start] += r;
      // Cancel the tail at the exact burst length, including overlapping hits.
      this.burstL[end] -= l * this.remainder;
      this.burstR[end] -= r * this.remainder;
    }
    // Each occupied frame excites every mode in its group, including simultaneous impacts.
    let slot = this.hitCount;
    while (slot > 0 && this.hitOffsets[slot - 1] > offset) slot--;
    if (!slot || this.hitOffsets[slot - 1] !== offset) {
      this.hitOffsets.copyWithin(slot + 1, slot, this.hitCount);
      this.hitOffsets[slot] = offset;
      this.hitCount++;
    }
  }

  render(
    left: Float64Array,
    right: Float64Array,
    weight: number,
    gain: number,
    intensity: number,
  ) {
    if (weight <= 0.02) {
      if (this.active || this.hitCount) {
        for (let i = 0; i < this.modes.length; i++) this.modes[i].reset();
        this.clearHits();
        this.burstL.fill(0);
        this.burstR.fill(0);
        this.envL = this.envR = 0;
        this.filter.reset();
      }
      this.active = false;
      return;
    }
    this.active = true;
    this.outputL.fill(0);
    this.outputR.fill(0);
    for (let i = 0; i < this.modes.length; i++)
      this.modes[i].render(
        this.outputL,
        this.outputR,
        i < this.split ? this.lowL : this.highL,
        i < this.split ? this.lowR : this.highR,
        this.hitOffsets,
        this.hitCount,
      );
    if (this.name !== "wood")
      this.renderNoise(this.outputL, this.outputR, gain, intensity);
    for (let i = 0; i < 128; i++) {
      left[i] += bankOutput(this.outputL[i]);
      right[i] += bankOutput(this.outputR[i]);
    }
    if (this.hitCount) this.clearHits();
  }

  private clearHits() {
    this.lowL.fill(0);
    this.lowR.fill(0);
    if (this.split !== this.modes.length) {
      this.highL.fill(0);
      this.highR.fill(0);
    }
    this.hitCount = 0;
  }

  private renderNoise(
    left: Float64Array,
    right: Float64Array,
    gain: number,
    intensity: number,
  ) {
    let rivulet = 0;
    if (this.name === "window") {
      if (this.flowBlocks-- <= 0) {
        this.flowTarget = 0.25 + 0.75 * this.noise.uniform();
        this.flowBlocks = Math.round(
          ((0.3 + this.noise.uniform()) * this.rate) / 128,
        );
      }
      this.flow += this.flowAlpha * (this.flowTarget - this.flow);
      rivulet = 0.07 * gain * intensity * this.flow;
    }
    const burstLevel =
      this.name === "canvas" ? 0.45 : this.name === "umbrella" ? 0.4 : 0.6;
    let { envL, envR, pos } = this;
    for (let i = 0; i < 128; i++) {
      envL = this.decay * envL + this.burstL[pos];
      envR = this.decay * envR + this.burstR[pos];
      this.burstL[pos] = this.burstR[pos] = 0;
      if (++pos === this.burstL.length) pos = 0;
      const n = this.filter.next(2 * this.noise.uniform() - 1);
      left[i] += (rivulet + burstLevel * envL) * n;
      right[i] += (rivulet + burstLevel * envR) * n;
    }
    this.pos = pos;
    this.envL = Math.abs(envL) < 1e-20 ? 0 : envL;
    this.envR = Math.abs(envR) < 1e-20 ? 0 : envR;
  }
}
