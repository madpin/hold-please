// Rain-window weather envelopes and glass impacts.
import { Flashes } from "../flash";
import { clamp } from "../params";
import type { RainGlass } from "../renderer";

export function windowWeather(clock: () => number) {
  const flashes = new Flashes();
  const hits: { x: number; y: number; size: number; at: number }[] = [];
  let seed = 1489;
  return {
    hits,
    light(time: number, reduced: boolean) {
      const onset = Math.max(...flashes.onsets.filter((at) => at <= time));
      if (!Number.isFinite(onset)) return 0;
      const rise = clamp((time - onset) / 0.1);
      const envelope = flashes.value(time, reduced);
      return Math.min(
        envelope,
        rise * rise * (3 - 2 * rise) * (reduced ? 0.3 : 1),
      );
    },
    flash(strength, at = clock()) {
      // Distant thunder lights the cloud bank without a visible channel.
      flashes.add(at, strength, clock());
    },
    glassHit(x, size = 0.5) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      if (hits.length === 24) hits.shift();
      hits.push({
        x: clamp(x),
        y: 0.07 + (0.86 * seed) / 4294967296,
        size: 0.008 + 0.014 * clamp(size),
        at: clock(),
      });
    },
  } satisfies Pick<RainGlass, "flash" | "glassHit"> & {
    light(time: number, reduced: boolean): number;
    hits: typeof hits;
  };
}
