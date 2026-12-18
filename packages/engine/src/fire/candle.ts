// Wick turbulence, slow flame motion and intermittent draughts.
import { exp2, pow } from "../dsp/math";
import { Gate } from "./gate";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK, FIRE_CANDLE_TRIM } from "./trims";

export function createCandle(init: FireComponentInit): FireComponent {
  const { rate } = init;
  const gate = new Gate(rate);
  const noise = init.rng(0, 0),
    motion = init.rng(0, 1);
  // A damped resonator with zeros at DC and Nyquist isolates the wick hiss.
  const omega = (2 * Math.PI * 2550) / rate;
  const alpha = Math.sin(omega) / 2.8;
  const input = alpha / (1 + alpha);
  const feedback = (2 * Math.cos(omega)) / (1 + alpha);
  const decay = (1 - alpha) / (1 + alpha);
  const breathPole = 1 - Math.exp((-2 * Math.PI * 440) / rate);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0,
    breath = 0;
  let gain = 0,
    gainStep = 0,
    width = 0,
    flutter = 0,
    target = 0,
    next = 0;
  return {
    gate,
    block(d) {
      const { burn, fire, fuel } = d.p;
      gate.target = fire.housing === "candle" && fuel.gas > 0.02 ? 1 : 0;
      if (!gate.active) return;
      if (d.frame >= next) {
        const draught = motion.uniform() < 0.12;
        next =
          d.frame + rate * (draught ? 0.09 : 0.18 + 0.7 * motion.uniform());
        target = draught ? -0.85 : motion.uniform() - 0.5;
      }
      flutter += (1 - Math.exp((-BLOCK * 12) / rate)) * (target - flutter);
      const level =
        FIRE_CANDLE_TRIM *
        fuel.gas *
        pow(d.I, 0.7) *
        exp2(fire.size) *
        burn.hiss *
        (1 + burn.flicker * flutter);
      gainStep = (level - gain) / BLOCK;
      width = burn.width * 0.22;
    },
    render(d, bus) {
      for (let i = 0; i < BLOCK; i++) {
        const x = 2 * noise.uniform() - 1;
        const hiss =
          input * (x - x2) + feedback * y1 - decay * y2 + 1e-20 - 1e-20;
        breath = breath + breathPole * (hiss - breath) + 1e-20 - 1e-20;
        gain += gainStep;
        const level = gain * gate.gain[i] * d.gust[i];
        bus.air.mid[i] += level * (hiss + 0.12 * breath);
        bus.air.side[i] += level * width * (hiss - y1);
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = hiss;
      }
    },
  };
}
