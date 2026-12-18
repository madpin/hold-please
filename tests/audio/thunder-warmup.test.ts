import { expect, spyOn, test } from "bun:test";
import { Engine, type EngineEvent } from "../../packages/engine/src";
import { ThunderBus } from "../../packages/engine/src/thunder/bus";
import { createDefaultScene } from "../../packages/scene/src";

test.each([0, 1, 2] as const)(
  "tier %i warm-up preserves PCM and events",
  (quality) => {
    const warmup = spyOn(ThunderBus, "warmup");
    try {
      const options = { sampleRate: 48000, seed: 7, quality };
      const cold = new Engine({ ...options, warmup: false });
      expect(warmup).toHaveBeenCalledTimes(0);
      const warm = new Engine(options);
      expect(warmup).toHaveBeenCalledWith(48000, quality === 0);
      const scene = createDefaultScene(options.seed);
      scene.thunder.distance = 0.1;
      function render(engine: Engine) {
        expect(engine.timeSec).toBe(0);
        const events: EngineEvent[] = [];
        expect(engine.drainEvents(events)).toBe(0);
        engine.setScene(scene, 0);
        const left = new Float32Array(5 * options.sampleRate);
        const right = left.slice();
        const flash = options.sampleRate;
        engine.render(left, right, flash);
        expect(
          engine.triggerStrike({
            u: 0,
            z: 0,
            beta: 1,
            bearing: 0.25,
            strokes: 1,
            seed: 1,
          }),
        ).toBe(true);
        engine.render(
          left.subarray(flash),
          right.subarray(flash),
          left.length - flash,
        );
        engine.drainEvents(events);
        expect(
          events.filter((e) => e.type === "lightning").map((e) => e.frame),
        ).toEqual([flash]);
        return { left, right, events };
      }
      const a = render(cold),
        b = render(warm);
      expect(
        Buffer.from(a.left.buffer).equals(Buffer.from(b.left.buffer)),
      ).toBe(true);
      expect(
        Buffer.from(a.right.buffer).equals(Buffer.from(b.right.buffer)),
      ).toBe(true);
      expect(a.events).toEqual(b.events);
      expect(warmup).toHaveBeenCalledTimes(1);
    } finally {
      warmup.mockRestore();
    }
  },
);
