// Wind-excited quarter-wave chimney modes. The air bus carries their sound through housing and distance.
import { Biquad } from "../dsp/biquad";
import { exp2, LN2, sin } from "../dsp/math";
import { Gate } from "./gate";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK, FIRE_FLUE_TRIM } from "./trims";

export function createFlue(init: FireComponentInit): FireComponent {
  const { rate } = init;
  const gate = new Gate(rate);
  const noise = init.rng(0, 0);
  const first = new Biquad(),
    third = new Biquad(),
    fifth = new Biquad();
  // Even the shortest tube's fifth harmonic is only 325 Hz.
  const stride = rate >= 32000 ? 8 : rate >= 16000 ? 4 : 1;
  const tubeRate = rate / stride;
  const noisePole = 1 - exp2((-2 * Math.PI * 450) / (tubeRate * LN2));
  const glide = 1 - exp2((-2 * Math.PI * 0.25 * BLOCK) / (rate * LN2));
  const tuning = 1 - exp2(-BLOCK / (0.18 * rate * LN2));
  const trim = FIRE_FLUE_TRIM * Math.sqrt(tubeRate / 90);
  let fundamental = 0,
    air = 0,
    last = 0,
    gain = 0,
    gainStep = 0;
  let ramp = false,
    firstLevel = 1,
    phase = 0;
  return {
    gate,
    block(d) {
      gate.target =
        d.d.hasFlue && d.quality > 0 && d.windSpeed > 0 && d.p.flue.moan > 0
          ? 1
          : 0;
      if (!gate.active) return;
      if (!gate.target) {
        gainStep = 0;
        return;
      }
      const target = 130 / Math.max(2, Math.min(12, d.p.flue.length));
      ramp = fundamental !== 0 && fundamental !== target;
      if (fundamental === 0) {
        fundamental = target;
        first.configure("bandpass", tubeRate, target, 30);
        third.configure("bandpass", tubeRate, 3 * target, 26);
        fifth.configure("bandpass", tubeRate, 5 * target, 22);
      } else if (ramp) {
        fundamental += tuning * (target - fundamental);
        if (Math.abs(target - fundamental) < 1e-6) fundamental = target;
        first.rampBandpass(tubeRate, fundamental, 30, BLOCK / stride);
        third.rampBandpass(tubeRate, 3 * fundamental, 26, BLOCK / stride);
        fifth.rampBandpass(tubeRate, 5 * fundamental, 22, BLOCK / stride);
      }
      // Reduce the subsonic fundamental smoothly on long tubes.
      firstLevel = Math.max(0.15, Math.min(1, (fundamental - 10) / 18));
      const draft = d.p.flue.draft;
      phase += (BLOCK / rate) * (0.3 + 1.7 * draft);
      phase -= Math.floor(phase);
      const pressure = d.windSpeed * (0.25 + 0.75 * d.windGust) * d.p.flue.moan;
      const next =
        trim * pressure * (1 + 0.12 * draft * sin(2 * Math.PI * phase));
      gainStep = (glide * (next - gain)) / BLOCK;
    },
    render(_d, bus) {
      const out = bus.air.mid;
      for (let i = 0; i < BLOCK; i += stride) {
        air += noisePole * (2 * noise.uniform() - 1 - air);
        const tone = ramp
          ? firstLevel * first.nextRampedBandpass(air) +
            0.85 * third.nextRampedBandpass(air) +
            0.62 * fifth.nextRampedBandpass(air)
          : firstLevel * first.nextBandpass(air) +
            0.85 * third.nextBandpass(air) +
            0.62 * fifth.nextBandpass(air);
        const step = (tone - last) / stride;
        for (let j = i; j < i + stride; j++) {
          gain += gainStep;
          last += step;
          out[j] += gate.gain[j] * gain * last;
        }
        last = tone;
      }
      ramp = false;
      if (!gate.active) {
        first.reset();
        third.reset();
        fifth.reset();
        fundamental = air = last = gain = 0;
      }
    },
  };
}
