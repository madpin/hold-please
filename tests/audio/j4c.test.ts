// End-to-end acoustic-space selection and full-scene render budget.
import { expect, test } from "bun:test";
import { Engine } from "../../packages/engine/src/index";
import { createDefaultScene } from "../../packages/scene/src/index";
import { benchmarkFullScene } from "../../tools/j4c-benchmark";

test("auto space matches the listener's explicit space", () => {
  for (const [listener, space] of [
    ["open", "field"],
    ["porch", "room"],
    ["indoors", "room"],
    ["car", "car"],
    ["tent", "none"],
  ] as const) {
    const scene = createDefaultScene(2);
    scene.env.listener = listener;
    const render = () => {
      const engine = new Engine({ sampleRate: 48000, seed: scene.seed });
      engine.setScene(scene, 0);
      const left = new Float32Array(16384),
        right = left.slice();
      engine.render(left, right, left.length);
      return [left, right];
    };
    const auto = render();
    scene.env.space = space;
    expect(render()).toEqual(auto);
  }
});
test("full-scene synthesis runs at least thirty times real time", () => {
  // Thread CPU time, best of three: a busy CI host preempts wall time but not the CPU a thread uses.
  let best = 0;
  for (let attempt = 0; attempt < 3 && best < 30; attempt++)
    best = Math.max(best, benchmarkFullScene().cpuSpeed);
  expect(best).toBeGreaterThanOrEqual(30);
}, 60000);
