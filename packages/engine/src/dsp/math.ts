// Deterministic elementary functions for DSP.

export const LN2 = Math.LN2;
const TAU = 6.283185307179586;
const HALF_PI = 1.5707963267948966;
const bits = new DataView(new ArrayBuffer(8));

// Relative error < 1e-8 for normal results. For subnormal results, allow one extra minimum-subnormal rounding step.
export function exp2(x: number): number {
  if (x >= 1024) return Infinity;
  if (x <= -1075) return 0;
  if (Number.isNaN(x)) return NaN;
  const n = Math.floor(x + 0.5);
  const t = (x - n) * LN2;
  const p =
    1 +
    t *
      (1 +
        t *
          (1 / 2 +
            t *
              (1 / 6 +
                t * (1 / 24 + t * (1 / 120 + t * (1 / 720 + t / 5040))))));
  const exponent = Math.max(-1022, Math.min(1023, n));
  bits.setUint32(0, (exponent + 1023) << 20);
  bits.setUint32(4, 0);
  const scale = bits.getFloat64(0);
  if (n < -1022) {
    bits.setUint32(0, (n + 2045) << 20);
    return p * bits.getFloat64(0) * scale;
  }
  return n === 1024 ? p * scale * 2 : p * scale;
}

// Absolute error < 1e-7 for positive finite inputs.
export function log2(x: number): number {
  if (x === 0) return -Infinity;
  if (x < 0 || Number.isNaN(x)) return NaN;
  if (x === Infinity) return Infinity;
  const subnormal = x < 2.2250738585072014e-308;
  bits.setFloat64(0, subnormal ? x * 4503599627370496 : x);
  const high = bits.getUint32(0);
  let exponent = (high >>> 20) - 1023 - (subnormal ? 52 : 0);
  bits.setUint32(0, (high & 0x000fffff) | 0x3ff00000);
  let m = bits.getFloat64(0);
  if (m > Math.SQRT2) {
    m *= 0.5;
    exponent++;
  }
  const z = (m - 1) / (m + 1);
  const z2 = z * z;
  return (
    exponent +
    (2 / LN2) * z * (1 + z2 * (1 / 3 + z2 * (1 / 5 + z2 * (1 / 7 + z2 / 9))))
  );
}

// Nonnegative bases. Relative error < 1e-6 for normal results with |y| <= 16.
export function pow(x: number, y: number): number {
  if (y === 0) return 1;
  return exp2(y * log2(x));
}

// Absolute error < 1e-7 for |x| <= 1e6 radians.
export function sin(x: number): number {
  let t = x - TAU * Math.round(x / TAU);
  if (t > HALF_PI) t = 2 * HALF_PI - t;
  if (t < -HALF_PI) t = -2 * HALF_PI - t;
  const q = t * t;
  return (
    t *
    (1 +
      q *
        (-1 / 6 +
          q *
            (1 / 120 +
              q *
                (-1 / 5040 +
                  q * (1 / 362880 + q * (-1 / 39916800 + q / 6227020800))))))
  );
}

// Absolute error < 1e-7 for |x| <= 1e6 radians.
export function cos(x: number): number {
  return sin(x + HALF_PI);
}

// Absolute error < 1e-8 over the real line.
export function tanh(x: number): number {
  const e = exp2((-2 / LN2) * Math.abs(x));
  const y = (1 - e) / (1 + e);
  return x < 0 ? -y : y;
}
