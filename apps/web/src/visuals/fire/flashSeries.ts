// Whole-frame flash metrics for deterministic fire regression evidence.
export type LinearRGB = readonly [number, number, number];

export function luminance([r, g, b]: LinearRGB) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function saturated([r, g, b]: LinearRGB) {
  return r > 0 && r / (r + g + b) >= 0.8;
}

function chromaticity([r, g, b]: LinearRGB) {
  const x = 0.4124 * r + 0.3576 * g + 0.1805 * b;
  const y = luminance([r, g, b]);
  const z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const d = x + 15 * y + 3 * z;
  return d ? [(4 * x) / d, (9 * y) / d] : [0, 0];
}

function perSecond(ends: number[], fps: number) {
  let first = 0;
  let max = 0;
  for (const [last, at] of ends.entries()) {
    while (at - ends[first] > fps) first++;
    max = Math.max(max, last - first + 1);
  }
  return max;
}

export function flashSeries(colors: readonly LinearRGB[], fps: number) {
  const light = colors.map(luminance);
  const general: number[] = [];
  const red: number[] = [];
  let maxStep = 0;
  let maxPulse = 0;
  let high = light[0];
  let low = high;
  let rising: boolean | undefined;
  let pending = false;
  let redStart = colors[0];
  let redDirection: boolean | undefined;
  for (let i = 1; i < light.length; i++) {
    const value = light[i];
    maxStep = Math.max(maxStep, Math.abs(value - light[i - 1]));
    if (
      rising !== undefined &&
      value > light[i - 1] !== rising &&
      value !== light[i - 1]
    ) {
      maxPulse = Math.max(maxPulse, high - low);
      high = low = light[i - 1];
    }
    if (value !== light[i - 1]) rising = value > light[i - 1];
    high = Math.max(value, high);
    low = Math.min(value, low);
  }
  maxPulse = Math.max(maxPulse, high - low);

  high = low = light[0];
  rising = undefined;
  for (let i = 1; i < light.length; i++) {
    const value = light[i];
    const up: boolean = rising !== true && value - low >= 0.1 && low < 0.8;
    const down = rising !== false && high - value >= 0.1 && value < 0.8;
    if (up || down) {
      if (pending) general.push(i);
      pending = !pending;
      rising = up;
      high = low = value;
    }
    high = Math.max(high, value);
    low = Math.min(low, value);

    const color = colors[i];
    const [u0, v0] = chromaticity(redStart);
    const [u1, v1] = chromaticity(color);
    if (
      (saturated(redStart) || saturated(color)) &&
      Math.hypot(u1 - u0, v1 - v0) > 0.2
    ) {
      const towardRed = u1 > u0;
      if (redDirection !== undefined && towardRed !== redDirection) {
        red.push(i);
        redDirection = undefined;
      } else redDirection = towardRed;
      redStart = color;
    } else if (saturated(redStart) === saturated(color)) {
      // Keep the strongest excursion in the current direction.
      if ((u1 - u0) * (saturated(color) ? 1 : -1) > 0) redStart = color;
    }
  }
  return {
    generalPerSecond: perSecond(general, fps),
    redPerSecond: perSecond(red, fps),
    maxStep,
    maxPulse,
  };
}
