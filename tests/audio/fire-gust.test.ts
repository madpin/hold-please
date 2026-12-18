// Puff rate, seeded drift and wind coupling at the bed's control input.
import { expect, test } from "bun:test";
import { FIRE_COMPONENTS } from "../../packages/engine/src/fire/registry";
import { BLOCK } from "../../packages/engine/src/fire/trims";
import { FireVoice } from "../../packages/engine/src/fire/voice";

function sample(seed: number, size: number, flicker: number, windGust = 0.5) {
  const rate = 16000;
  const voice = new FireVoice(
    { rate, seed, quality: 2 },
    FIRE_COMPONENTS.filter((s) => s.id === "gust"),
  );
  voice.setParams({ fire: { size }, burn: { flicker } }, 0);
  const values = new Float64Array((40 * rate) / BLOCK);
  const ctx = {
    frame: 0,
    timeSec: 0,
    windGust,
    rainPresent: false,
    rainLevel: 0,
    layerGain: 1,
    quality: 2 as const,
  };
  for (let i = 0; i < values.length; i++) {
    ctx.frame = i * BLOCK;
    ctx.timeSec = ctx.frame / rate;
    voice.block(ctx);
    values[i] = voice.drive.gust[BLOCK - 1];
  }
  return values;
}

test("gust stays smooth and centred with bounded wind coupling", () => {
  const neutral = sample(42, 0.4, 1);
  const windy = sample(42, 0.4, 1, 1);
  let largestStep = 0,
    windError = 0;
  for (let i = 1; i < neutral.length; i++) {
    largestStep = Math.max(largestStep, Math.abs(neutral[i] - neutral[i - 1]));
    if (i > 8)
      windError = Math.max(windError, Math.abs(windy[i] - 1.125 * neutral[i]));
  }
  const mean = neutral.reduce((sum, value) => sum + value, 0) / neutral.length;
  expect(mean).toBeCloseTo(1, 1);
  expect(Math.min(...neutral)).toBeGreaterThan(0.25);
  expect(Math.max(...neutral)).toBeLessThan(2.12);
  expect(largestStep).toBeLessThan(0.1);
  expect(windError).toBeLessThan(1e-12);
  expect(sample(42, 0.4, 1)).toEqual(neutral);
  expect(sample(43, 0.4, 1)).not.toEqual(neutral);
});

test("larger fires breathe more slowly and flicker increases puff depth", () => {
  function stats(size: number) {
    const low = sample(9, size, 0);
    const high = sample(9, size, 1);
    // Subtraction cancels the shared drift baseline, isolating the puff excursions.
    let crossings = 0,
      max = 0;
    for (let i = 1; i < low.length; i++) {
      if (high[i] > low[i] && high[i - 1] <= low[i - 1]) crossings++;
      max = Math.max(max, high[i] - low[i]);
    }
    return { hz: crossings / 40, max };
  }
  const small = stats(0);
  const large = stats(1);
  expect(small.hz).toBeCloseTo(3, 0);
  expect(large.hz).toBeCloseTo(1.5 / Math.sqrt(3), 1);
  expect(small.max).toBeGreaterThan(0.3);
});
