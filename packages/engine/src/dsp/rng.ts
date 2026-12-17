// Seeded xoshiro128** randomness and independent voice seeds.
import { cos, LN2, log2 } from "./math";

function mix(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}

export function hash(
  seed: number,
  layerId: number,
  voiceIndex: number,
): number {
  return mix(
    mix(seed ^ 0x9e3779b9) ^ mix(layerId) ^ mix(voiceIndex ^ 0x85ebca6b),
  );
}

export class Rng {
  private a = 0;
  private b = 0;
  private c = 0;
  private d = 0;

  constructor(seed: number) {
    this.reset(seed);
  }

  reset(seed: number) {
    this.a = mix(seed + 0x9e3779b9);
    this.b = mix(seed + 2 * 0x9e3779b9);
    this.c = mix(seed + 3 * 0x9e3779b9);
    this.d = mix(seed + 4 * 0x9e3779b9);
  }

  uint32(): number {
    const m = Math.imul(this.b, 5);
    const result = Math.imul((m << 7) | (m >>> 25), 9) >>> 0;
    const t = this.b << 9;
    this.c ^= this.a;
    this.d ^= this.b;
    this.b ^= this.c;
    this.a ^= this.d;
    this.c ^= t;
    this.d = (this.d << 11) | (this.d >>> 21);
    return result;
  }

  uniform(): number {
    return (this.uint32() >>> 8) / 16777216;
  }

  normal(): number {
    return (
      Math.sqrt(2 * this.exponential(1)) *
      cos(6.283185307179586 * this.uniform())
    );
  }

  exponential(mean: number): number {
    return -mean * LN2 * log2(1 - this.uniform());
  }
}
