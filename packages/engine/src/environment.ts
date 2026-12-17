// Listener transmission for distant rain and thunder.
import type { Scene } from "../../scene/src/index";
import { Biquad } from "./dsp/biquad";

type Listener = Scene["env"]["listener"];
export const defaultSpaces = {
  open: "field",
  porch: "room",
  indoors: "room",
  car: "car",
  tent: "none",
} as const satisfies Record<Listener, Scene["env"]["space"]>;

const transmission = {
  open: { rainHz: 0, rainGain: 1, thunderHz: 0, thunderGain: 1 },
  porch: {
    rainHz: 0,
    rainGain: 0.6309573445,
    thunderHz: 0,
    thunderGain: 0.8912509381,
  },
  indoors: {
    rainHz: 3200,
    rainGain: 0.3548133892,
    thunderHz: 1200,
    thunderGain: 0.5011872336,
  },
  car: {
    rainHz: 2400,
    rainGain: 0.316227766,
    thunderHz: 800,
    thunderGain: 0.316227766,
  },
  tent: {
    rainHz: 4000,
    rainGain: 0.5011872336,
    thunderHz: 2000,
    thunderGain: 0.5623413252,
  },
};

function approach(current: number, target: number, alpha: number) {
  return Math.abs(current - target) < 1e-8
    ? target
    : current + alpha * (target - current);
}

class Transmission {
  private lowpass = new Biquad();
  private cutoff = 0;
  private gain = 1;
  private wet = 0;

  update(
    rate: number,
    hz: number,
    gain: number,
    alpha: number,
    cutoffAlpha: number,
  ) {
    this.gain = approach(this.gain, gain, alpha);
    this.wet = approach(this.wet, Number(hz > 0), cutoffAlpha);
    const cutoff =
      this.cutoff === 0
        ? hz
        : approach(this.cutoff, hz || this.cutoff, cutoffAlpha);
    if (cutoff !== this.cutoff) {
      this.cutoff = cutoff;
      this.lowpass.configure("lowpass", rate, cutoff);
    }
    if (!this.wet) this.lowpass.reset();
  }

  next(input: number) {
    if (!this.wet) return input * this.gain;
    const filtered = this.lowpass.next(input);
    return (input + this.wet * (filtered - input)) * this.gain;
  }
}

export class EnvironmentChannel {
  private readonly rainFilter = new Transmission();
  private readonly thunderFilter = new Transmission();
  private readonly roof = new Biquad();
  private roofMix = 0;
  crackGain = 1;

  constructor(private readonly rate: number) {
    this.roof.configure("bandpass", rate, 180, 3);
  }

  update(listener: Listener, alpha: number, cutoffAlpha: number) {
    const { rainHz, rainGain, thunderHz, thunderGain } = transmission[listener];
    this.rainFilter.update(this.rate, rainHz, rainGain, alpha, cutoffAlpha);
    this.thunderFilter.update(
      this.rate,
      thunderHz,
      thunderGain,
      alpha,
      cutoffAlpha,
    );
    this.roofMix = approach(this.roofMix, listener === "car" ? 0.4 : 0, alpha);
    if (!this.roofMix) this.roof.reset();
    this.crackGain = approach(
      this.crackGain,
      Number(listener !== "indoors"),
      alpha,
    );
  }

  rain(input: number) {
    const transmitted = this.rainFilter.next(input);
    return this.roofMix
      ? transmitted + this.roofMix * this.roof.nextBandpass(transmitted)
      : transmitted;
  }

  thunder(input: number) {
    return this.thunderFilter.next(input);
  }
}
