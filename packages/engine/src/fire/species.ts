// Wood acoustics, moisture-dependent onset rates and truncated energy distribution.
import { pow } from "../dsp/math";
import type { FireDrive } from "./drive";

function wood(
  rate: number,
  shift: number,
  low: number,
  high: number,
  cluster: number,
  body: number,
  spit: number,
) {
  return { rate, shift, low, high, cluster, body, spit };
}
export const SPECIES = {
  mixed: wood(1, 0, 3500, 3500, 0.25, 1, 0),
  pine: wood(1.5, -0.2, 3000, 6000, 0.35, 1, 0.6),
  cedar: wood(1.3, -0.1, 3000, 5000, 0.3, 1, 0.5),
  oak: wood(0.5, 0.1, 2500, 2500, 0.15, 0.8, 0),
  birch: wood(1.4, 0.2, 3000, 7000, 0.25, 0.65, 0.15),
  fruit: wood(0.6, 0.1, 2500, 4000, 0.15, 1, 0),
};
export function onsetRates(d: FireDrive, out: Float64Array) {
  const { fuel, burn } = d.p,
    s = SPECIES[fuel.species],
    wet = fuel.moisture;
  const scale =
    d.I *
    Math.sqrt(d.I) *
    burn.crackle *
    s.rate *
    pow(14 / fuel.logSize, 0.8) *
    d.d.woodFraction;
  out[0] = Math.min(140, 32 * scale * (1 - 0.95 * wet));
  out[1] = Math.min(24, 2.1 * scale * (1 - 0.94 * wet));
  out[2] = Math.min(12, scale * (0.08 + 5 * wet * wet + s.spit * fuel.resin));
}
export function eventAmplitude(u: number, tau: number) {
  // Emax = 1, Emin = 10^-3.6 (36 dB in amplitude).
  const lo = pow(0.000251188643150958, 1 - tau);
  return pow(lo + u * (1 - lo), 0.5 / (1 - tau));
}
