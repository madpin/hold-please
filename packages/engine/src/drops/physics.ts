// Drop diameters, arrival rates and effective surface weights.
import { exp2, LN2, log2, pow } from "../dsp/math";

export const modalSurfaces = [
  "window",
  "metal",
  "canvas",
  "umbrella",
  "wood",
] as const;
export const surfaces = [
  "water",
  "plants",
  "asphalt",
  ...modalSurfaces,
  "gutter",
] as const;
export const Ground = -1;
export const Water = surfaces.indexOf("water");
export const Plants = surfaces.indexOf("plants");
export const Asphalt = surfaces.indexOf("asphalt");
export const Window = surfaces.indexOf("window");
export const GutterSurface = surfaces.indexOf("gutter");
export type Solo = (typeof surfaces)[number] | "ground";
const centroids = [4500, 3500, 6000, 3000, 2200, 1200, 1000, 800, 1000];

export function arrivalRate(i: number, close: number, distance: number) {
  return (4 + 90 * pow(i, 1.6)) * close * (1 - distance) ** 2;
}

export function lambda(i: number, size: number) {
  return (4.1 * pow(0.2 * pow(250, i), -0.21)) / size;
}

export function diameter(slope: number, u: number) {
  return 0.5 - (LN2 * log2(1 - u * (1 - exp2((-4.5 * slope) / LN2)))) / slope;
}

export function impact(d: number) {
  return d * Math.sqrt(d) * (9.65 - 10.3 * exp2((-0.6 * d) / LN2));
}

// Mean impact² of a drop for slopes 2^(k/4 − 1), k = 0…20 (0.5 to 16 per mm).
const energies = Array.from({ length: 21 }, (_, k) => {
  const slope = exp2(k / 4 - 1);
  let sum = 0,
    weight = 0;
  for (let n = 0; n < 256; n++) {
    const x = (4.5 * (n + 0.5)) / 256;
    const p = exp2((-slope * x) / LN2);
    sum += p * impact(0.5 + x) ** 2;
    weight += p;
  }
  return sum / weight;
});

export function dropEnergy(slope: number) {
  const k = Math.max(0, Math.min(19.999, 4 * (log2(slope) + 1)));
  const n = Math.floor(k);
  return energies[n] + (energies[n + 1] - energies[n]) * (k - n);
}

export class SurfaceMix {
  readonly weights = new Float64Array([0.3, 0.4, 0.2, 0, 0, 0, 0, 0, 0]);
  readonly targets = this.weights.slice();
  readonly floors = new Float64Array(surfaces.length);
  readonly multipliers = new Float64Array(surfaces.length).fill(1);
  total = 0;
  norm = 1;
  centroid = 3000;

  update(alpha: number) {
    let total = 0,
      power = 0,
      weighted = 0;
    for (let i = 0; i < surfaces.length; i++) {
      const target =
        Math.max(this.targets[i], this.floors[i]) * this.multipliers[i];
      const delta = target - this.weights[i];
      this.weights[i] =
        alpha === 1 || Math.abs(delta) < 1e-8
          ? target
          : this.weights[i] + alpha * delta;
      const w = this.weights[i];
      total += w;
      power += w * w;
      weighted += w * centroids[i];
    }
    this.total = total;
    this.norm = Math.sqrt(Math.max(1, power));
    this.centroid = total < 0.02 ? 3000 : weighted / total;
  }

  pick(u: number) {
    if (this.total < 0.02) return Ground;
    let threshold = u * this.total;
    for (let i = 0; i < this.weights.length - 1; i++) {
      threshold -= this.weights[i];
      if (threshold < 0) return i;
    }
    return this.weights.length - 1;
  }
}
