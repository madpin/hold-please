// Sample-level comparison with an identical unstruck rain bed.
import { expect, mock, test } from "bun:test";
import { Engine, type EngineEvent, resolveStrike } from "@hold-please/engine";
import {
  createDefaultScene,
  director,
  directorSlice,
} from "@hold-please/scene";
import { scheduleFlash } from "./schedule";

for (const mode of ["realistic", "compressed"] as const)
  test(`director flash precedes rendered thunder by the ${mode} travel time`, () => {
    const scene = createDefaultScene();
    scene.seed = 0;
    scene.thunder.distance = 0.5;
    scene.thunder.delayMode = mode;
    const candidate = director(directorSlice(scene), 0, 1).events.find(
      (e) => e.type === "lightning",
    );
    if (!candidate) throw Error("Missing test strike");
    const rate = 48000;
    const pair = Array.from({ length: 2 }, () => {
      const engine = new Engine({
        sampleRate: rate,
        seed: scene.seed,
        quality: 0,
      });
      engine.setScene(scene, 0);
      return { engine, l: new Float32Array(128), r: new Float32Array(128) };
    });
    const [strike, bed] = pair;
    const resolved = resolveStrike(candidate, scene);
    expect(resolved.delaySec).toBeCloseTo(
      resolved.plan.min / (resolved.c * (mode === "compressed" ? 4 : 1)),
      10,
    );
    expect(strike.engine.triggerStrike(candidate)).toBe(true);
    const events: EngineEvent[] = [];
    let onset = -1;
    for (
      let frame = 0;
      frame < (candidate.t + resolved.delaySec + 0.1) * rate && onset < 0;
      frame += 128
    ) {
      for (const p of pair) p.engine.render(p.l, p.r, 128);
      strike.engine.drainEvents(events);
      const n = strike.l.findIndex(
        (v, i) =>
          Math.abs(v - bed.l[i]) + Math.abs(strike.r[i] - bed.r[i]) > 1e-7,
      );
      if (n >= 0) onset = frame + n;
    }
    const lightning = events.find((e) => e.type === "lightning");
    if (!lightning) throw Error("Missing lightning event");
    expect(lightning.frame).toBe(Math.round(candidate.t * rate));
    expect(onset).toBeGreaterThan(lightning.frame);
    expect(
      Math.abs((onset - lightning.frame) / rate - resolved.delaySec),
    ).toBeLessThan(0.02);
  });
test("renderer flash receives the event audio time including context origin", () => {
  const flash = mock(() => {});
  const e = {
    type: "lightning" as const,
    frame: 22050,
    energy: 1,
    distM: 4000,
    bearing: 0,
    flashSeed: 3,
    strokes: 2,
    delaySec: 8,
  };
  scheduleFlash({ flash }, e, 7, 44100);
  expect(flash).toHaveBeenCalledWith(0.9, 7.5, e);
});
