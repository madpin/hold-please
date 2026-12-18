// Benchmark ratios use thread CPU and a rain reference measured in this process.
import { expect, test } from "bun:test";
import { FIRE_COMPONENTS } from "../../packages/engine/src/fire/registry";
import { BLOCK } from "../../packages/engine/src/fire/trims";
import { FireVoice } from "../../packages/engine/src/fire/voice";
import { fireBench } from "../../tools/fire-bench";

test("empty fire shell and closed bed stay within their CPU budgets", () => {
  const { checks } = fireBench(1, 2);
  expect(checks.shell.actual).toBeLessThanOrEqual(0.05 * 1.25);
  expect(checks.closedFraction.actual).toBeLessThanOrEqual(0.01 * 1.25);
}, 30_000);

test("sleeping components wake with the same samples as a polled registry", () => {
  const init = { rate: 16000, seed: 101, quality: 2 as const };
  const polled = FIRE_COMPONENTS.map(({ canSleep: _, ...spec }) => spec);
  const voices = [new FireVoice(init), new FireVoice(init, polled)];
  for (const voice of voices) {
    voice.timeline.push(
      {
        v: 1,
        fv: 1,
        kind: "fire",
        seed: init.seed,
        sliceHash: "cpu",
        t0: 0,
        t1: 2,
        curves: {},
        events: [{ t: 0.16, kind: "poker" }],
      },
      0,
    );
  }
  for (let block = 0; block < 160; block++) {
    for (const voice of voices) {
      if (block === 32)
        voice.setParams(
          { fire: { housing: "stove" }, flue: { moan: 1 }, fuel: { gas: 1 } },
          0,
        );
      if (block === 48) voice.setParams({ fire: { housing: "candle" } }, 0);
      if (block === 60)
        voice.setParams({ fuel: { gas: 0, electric: 0.4, coal: 0.4 } }, 0.2);
      voice.block({
        frame: block * BLOCK,
        timeSec: (block * BLOCK) / init.rate,
        windSpeed: block < 42 ? 0 : 1,
        windGust: 0.5,
        quality: init.quality,
        rainPresent: false,
        rainLevel: 0,
        layerGain: 1,
      });
    }
    expect(voices[0].fireMid).toEqual(voices[1].fireMid);
    expect(voices[0].fireSide).toEqual(voices[1].fireSide);
    expect(voices[0].fireSend).toEqual(voices[1].fireSend);
  }
});
