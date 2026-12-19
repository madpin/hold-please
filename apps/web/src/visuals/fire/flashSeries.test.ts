import { expect, test } from "bun:test";
import { createEvents } from "./events";
import { flashSeries, type LinearRGB } from "./flashSeries";
import {
  duration,
  sampleRate,
  scenarios,
  stressInput,
} from "./flashSeries.fixture";
import { windowWeather } from "./windowWeather";

test("flash metrics detect opposing general and saturated-red transitions", () => {
  const values = Array.from(
    { length: 10 },
    (_, i): LinearRGB => (i % 2 ? [1, 0, 0] : [0, 0, 1]),
  );
  expect(flashSeries(values, 30)).toMatchObject({
    generalPerSecond: 4,
    redPerSecond: 4,
  });
  const slow = [
    [0.1, 0.1, 0.1],
    [0.15, 0.15, 0.15],
    [0.3, 0.3, 0.3],
    [0.24, 0.24, 0.24],
    [0.1, 0.1, 0.1],
  ] as const;
  expect(flashSeries(slow, 30).generalPerSecond).toBe(1);
});

for (const scenario of scenarios) {
  test(`dense mixed-scene ${scenario} light meets the whole-frame flash thresholds`, () => {
    let now = 0;
    const events = createEvents();
    const weather = windowWeather(() => now);
    const colors: LinearRGB[] = [];
    for (let i = 0; i < duration * sampleRate; i++) {
      const input = stressInput(i);
      now = input.time;
      if (input.fire && scenario !== "lightning") events.event(input.fire, now);
      if (input.lightning && scenario !== "fire") weather.flash(1, now);
      const fire = events.light(now);
      const strike = weather.light(now, false);
      // Model area-weighted warm fire and cool window light after compositing.
      colors.push([
        0.11 + 0.32 * fire + 0.08 * strike,
        0.047 + 0.18 * fire + 0.12 * strike,
        0.018 + 0.04 * fire + 0.2 * strike,
      ]);
    }
    const metrics = flashSeries(colors, sampleRate);
    expect(metrics.maxStep).toBeGreaterThan(0);
    expect(metrics.generalPerSecond).toBeLessThanOrEqual(3);
    expect(metrics.redPerSecond).toBeLessThanOrEqual(3);
  });
}
