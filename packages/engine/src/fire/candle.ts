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
  const stride = rate >= 32000 ? 2 : 1;
  const wickRate = rate / stride;
  const flutterPole = 1 - Math.exp((-BLOCK * 12) / rate);
  const omega = 2 * Math.PI * Math.min(0.45, 2550 / wickRate);
  const alpha = Math.sin(omega) / 2.8;
  const input = alpha / (1 + alpha);
  const feedback = (2 * Math.cos(omega)) / (1 + alpha);
  const decay = (1 - alpha) / (1 + alpha);
  const breathPole = 1 - Math.exp((-2 * Math.PI * 440) / wickRate);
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
      flutter += flutterPole * (target - flutter);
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
      let prevInput = x1,
        olderInput = x2,
        prevHiss = y1,
        olderHiss = y2;
      let breathState = breath,
        level = gain;
      const mid = bus.air.mid,
        side = bus.air.side;
      for (let i = 0; i < BLOCK; i += stride) {
        const x = 2 * noise.uniform() - 1;
        const hiss =
          input * (x - olderInput) +
          feedback * prevHiss -
          decay * olderHiss +
          1e-20 -
          1e-20;
        breathState =
          breathState + breathPole * (hiss - breathState) + 1e-20 - 1e-20;
        const air = hiss + 0.12 * breathState;
        const spread = width * (hiss - prevHiss);
        if (stride === 2) {
          level += gainStep;
          const g = level * gate.gain[i] * d.gust[i];
          mid[i] += g * (0.5 * (prevHiss + hiss) + 0.12 * breathState);
          side[i] += g * 0.5 * width * (hiss - olderHiss);
        }
        const last = i + stride - 1;
        level += gainStep;
        const g = level * gate.gain[last] * d.gust[last];
        mid[last] += g * air;
        side[last] += g * spread;
        olderInput = prevInput;
        prevInput = x;
        olderHiss = prevHiss;
        prevHiss = hiss;
      }
      gain = level;
      breath = breathState;
      x1 = prevInput;
      x2 = olderInput;
      y1 = prevHiss;
      y2 = olderHiss;
    },
  };
}
