// Seeded lightning channels on a shared grid of 17 height samples.
import { clamp } from "./params";

export function makeBolt(bearing: number, seed: number) {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function path(start: number, end: number, segments: number) {
    const x = new Float32Array(segments + 1);
    x[0] = start;
    x[segments] = clamp(end);
    for (let step = segments; step >= 2; step /= 2)
      for (let i = 0; i < segments; i += step)
        x[i + step / 2] = clamp(
          (x[i] + x[i + step]) / 2 + (random() - 0.5) * step * 0.021,
        );
    return x;
  }
  const main = path(
    0.5 + 0.4 * clamp(bearing, -1, 1),
    0.42 + 0.4 * clamp(bearing, -1, 1),
    16,
  );
  const count = random() < 0.5 ? 1 : 2;
  const branches = Array.from({ length: count }, (_, i) => {
    const row = 5 + i * 4 + Math.floor(random() * 4);
    const start = main[row];
    const direction =
      start < 0.18 ? 1 : start > 0.82 ? -1 : random() < 0.5 ? -1 : 1;
    return {
      row,
      x: path(start, start + direction * (0.055 + 0.1 * random()), 4),
    };
  });
  return { main, branches };
}
