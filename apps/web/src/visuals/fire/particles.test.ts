import { describe, expect, test } from "bun:test";
import type { TimedFireEvent } from "./events";
import { particleBirths, particleCounts, particlePosition } from "./particles";

describe("fire particle populations", () => {
  test("caps by tier, with reduced-motion overrides", () => {
    expect(particleCounts(0, true)).toEqual({ embers: 0, sparks: 0 });
    expect(particleCounts(1, false)).toEqual({ embers: 60, sparks: 120 });
    expect(particleCounts(2, false)).toEqual({ embers: 200, sparks: 400 });
    for (const tier of [1, 2] as const)
      expect(particleCounts(tier, true)).toEqual({ embers: 40, sparks: 20 });
  });
  test("trajectories can be sampled out of order or after a long seek", () => {
    for (const kind of ["ember", "spark"] as const) {
      const sample = (t: number, birth = 0, seed = 51) =>
        particlePosition(kind, seed, birth, t, 0.6, 0.2);
      expect(sample(10, 10)).toEqual([0, 0]);
      const first = sample(0.5);
      sample(4);
      expect(sample(0.5)).toEqual(first);
      expect(sample(8100.5, 8100)).toEqual(first);
      expect(sample(0.5, 0, 52)).not.toEqual(first);
      expect(first[1]).toBeGreaterThan(0);
    }
    const y = (t: number) => particlePosition("spark", 51, 0, t, 0.6, 0.2)[1];
    expect(y(3)).toBeLessThan(y(0.6));
  });
  test("event frame selects scatter, timestamp places births", () => {
    const event: TimedFireEvent = {
      kind: "pop",
      frame: 123456,
      at: 1.75,
      x: -0.2,
      amp: 0.8,
    };
    const births = particleBirths(event);
    expect(births).toHaveLength(34);
    expect(births).toEqual(particleBirths({ ...event }));
    expect(births[0].at).toBe(event.at);
    expect(new Set(births.map((b) => b.seed)).size).toBe(births.length);
    for (const b of births) {
      expect(b.at).toBeGreaterThanOrEqual(event.at);
      expect(b.at).toBeLessThan(event.at + 0.075);
    }
    expect(particleBirths({ ...event, frame: event.frame + 1 })).not.toEqual(
      births,
    );
    expect(particleBirths({ ...event, kind: "tick", amp: 0.04 })).toHaveLength(
      0,
    );
    expect(particleBirths({ ...event, kind: "relay" })).toHaveLength(0);
  });
});
