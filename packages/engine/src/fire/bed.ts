// Three-band filtered combustion noise, split at the low-band bypass.
// F3 supplies the calibrated roar, lapping and hiss models.
import { exp2, LN2, pow } from "../dsp/math";
import { Gate } from "./gate";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK, FIRE_BED_TRIM } from "./trims";
export function createBed(init: FireComponentInit): FireComponent {
  const rng = init.rng(0, 0),
    gate = new Gate(init.rate);
  const pole = (hz: number) =>
    1 - exp2((-2 * Math.PI * hz) / (LN2 * init.rate));
  const a = pole(40),
    b = pole(250),
    c = pole(1600);
  let deep = 0,
    body = 0,
    high = 0,
    level = 0;
  return {
    gate,
    block(drive) {
      gate.target = drive.p.burn.roar > 0 ? 1 : 0;
      if (!gate.target) return;
      level = FIRE_BED_TRIM * pow(drive.I, 0.7) * drive.p.burn.roar;
    },
    render(drive, bus) {
      for (let i = 0; i < BLOCK; i++) {
        const white = 2 * rng.uniform() - 1;
        deep = deep + a * (white - deep) + 1e-20 - 1e-20;
        body = body + b * (white - body) + 1e-20 - 1e-20;
        high = high + c * (white - high) + 1e-20 - 1e-20;
        const gain = level * drive.gust[i] * gate.gain[i];
        bus.low.mid[i] += gain * (6 * deep + 2 * body);
        bus.bed.mid[i] += gain * 0.65 * (high - body);
      }
    },
  };
}
