// Coal-bed rumble, glassy fracture pings and shifting clinker modes.
import { cos, exp2, LN2, pow, sin } from "../dsp/math";
import { Candidates, MAX_RATE } from "./candidates";
import type { FireBuses } from "./drive";
import { Gate } from "./gate";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK, EVENT_FLOOR, FIRE_COAL_TRIM } from "./trims";

class Mode {
  remaining = 0;
  pole = 0;
  feedback = 0;
  current = 0;
  previous = 0;
  pan = 0;

  start(rate: number, hz: number, tau: number, amp: number, pan: number) {
    const angle = 2 * Math.PI * Math.min(0.42, hz / rate);
    const radius = exp2(-1 / (LN2 * tau * rate));
    this.pole = 2 * radius * cos(angle);
    this.feedback = radius * radius;
    this.previous = 0;
    this.current = amp * radius * sin(angle);
    this.pan = pan;
    this.remaining = Math.ceil(5 * tau * rate);
  }

  render(
    from: number,
    to: number,
    gain: Float64Array,
    level: number,
    bus: FireBuses,
  ) {
    const end = Math.min(to, from + this.remaining);
    for (let i = from; i < end; i++) {
      const current = this.current;
      this.current =
        this.pole * current - this.feedback * this.previous + 1e-20 - 1e-20;
      this.previous = current;
      const sample =
        current * gain[i] * level * Math.min(1, this.remaining-- / 32);
      bus.events.mid[i] += sample;
      bus.events.side[i] -= sample * this.pan;
    }
  }
}

export function createCoal(init: FireComponentInit): FireComponent {
  const { rate, ring } = init;
  const gate = new Gate(rate);
  const rumble = init.rng(0, 0);
  const candidates = new Candidates(init.rng(0, 1).uint32(), rate);
  const modes = Array.from({ length: 8 }, () => new Mode());
  const stride = 32;
  const pole = (hz: number) =>
    1 - exp2((-2 * Math.PI * hz * stride) / (rate * LN2));
  const brownPole = pole(47),
    lowPass = pole(108),
    dcPole = pole(21);
  const normalization = Math.sqrt(rate / (stride * 47));
  let brown = 0,
    low = 0,
    dc = 0,
    previous = 0;
  let nextMode = 0,
    nextVisual = 0,
    lastBlock = -BLOCK;
  function start(hz: number, tau: number, amp: number, pan: number) {
    modes[nextMode].start(rate, hz, tau, amp, pan);
    nextMode = (nextMode + 1) % modes.length;
  }
  function renderModes(
    from: number,
    to: number,
    level: number,
    bus: FireBuses,
  ) {
    for (let m = 0; m < modes.length; m++) {
      const mode = modes[m];
      if (mode.remaining) mode.render(from, to, gate.gain, level, bus);
    }
  }
  return {
    gate,
    block(d) {
      gate.target = d.p.fuel.coal > 0.02 ? 1 : 0;
    },
    render(d, bus) {
      const { burn, fuel, fire } = d.p;
      const strength = fuel.coal * pow(d.I, 0.7);
      const level = strength * FIRE_COAL_TRIM;
      const body = level * burn.roar * exp2(fire.size);
      if (d.frame !== lastBlock + BLOCK) {
        for (let j = 0; j < modes.length; j++) modes[j].remaining = 0;
        brown = low = dc = previous = 0;
      }
      lastBlock = d.frame;
      // Interpolate the sub-120 Hz pressure at audio rate, including the slow gust envelope.
      let pressure = previous,
        brownState = brown,
        lowState = low,
        dcState = dc;
      const out = bus.low.mid,
        gain = gate.gain;
      for (let j = 0; j < BLOCK; j += stride) {
        brownState =
          brownState +
          brownPole * (2 * rumble.uniform() - 1 - brownState) +
          1e-20 -
          1e-20;
        lowState = lowState + lowPass * (brownState - lowState) + 1e-20 - 1e-20;
        dcState = dcState + dcPole * (lowState - dcState) + 1e-20 - 1e-20;
        const x = normalization * (lowState - dcState) * d.gust[j + stride - 1];
        // Saturate large pressure excursions before interpolation, retaining the quiet rumble.
        const next = (body * x) / Math.sqrt(1 + 0.45 * x * x);
        const step = (next - pressure) / stride;
        for (let i = j; i < j + stride; i++) {
          pressure += step;
          out[i] += pressure * gain[i];
        }
        pressure = next;
      }
      previous = pressure;
      brown = brownState;
      low = lowState;
      dc = dcState;
      const end = d.frame + BLOCK;
      const accept = (2.8 * strength * burn.crackle) / MAX_RATE[2];
      let at = 0;
      for (
        let sec = Math.floor(d.frame / rate);
        gate.target && sec * rate < end;
        sec++
      ) {
        const bin = candidates.bin(2, sec);
        while (bin.cursor < bin.count && bin.frames[bin.cursor] < end) {
          const index = bin.cursor++,
            k = 4 * index,
            frame = bin.frames[index];
          if (frame < d.frame || bin.uniforms[k] >= accept) continue;
          // Inverse CDF of a truncated A^-2 density, spanning 12 dB.
          const amp = 0.22 / (1 - 0.75 * bin.uniforms[k + 1]);
          const offset = frame - d.frame;
          const audible = amp * strength * gate.gain[offset];
          if (audible <= d.d.eventFloor) continue;
          renderModes(at, offset, level, bus);
          at = offset;
          const pan =
            (2 * bin.uniforms[k + 2] - 1) *
            burn.width *
            (0.3 + 0.7 * fire.size);
          const u = bin.uniforms[k + 3];
          if (u < 0.75) {
            start(3200 + 3300 * u, 0.0102 + 0.0008 * u, amp, pan);
          } else {
            const hz = 1500 + 2000 * (u - 0.75);
            start(hz, 0.023, 0.65 * amp, pan);
            start(1.91 * hz, 0.015, 0.35 * amp, pan);
          }
          const perceptual = Math.min(
            1,
            Math.sqrt(
              audible * (d.d.eventFloor ? EVENT_FLOOR / d.d.eventFloor : 1),
            ),
          );
          if (perceptual > 0.08 && frame >= nextVisual) {
            ring.emit("tick", frame, pan, perceptual);
            nextVisual = frame + Math.ceil(rate / 20);
          }
        }
      }
      renderModes(at, BLOCK, level, bus);
    },
  };
}
