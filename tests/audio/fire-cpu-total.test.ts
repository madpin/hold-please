// Q2 engine totals over 20 seconds against same-process rainUnit references.
import { expect, test } from "bun:test";
import { FIRE_PRESETS, MIX_PRESETS } from "../../packages/scene/src/index";
import { measurePresetTotal } from "../../tools/fire-bench";
import { measureRainUnit } from "../../tools/rain-unit";

test("fire and rain+fire preset totals fit their CPU budgets with 25% margin", () => {
  const scenes = Object.entries({ ...FIRE_PRESETS, ...MIX_PRESETS });
  const samples = new Map<string, number[]>();
  for (let run = 0; run < 3; run++) {
    const { medianRainUnit } = measureRainUnit({ runs: 1, seconds: 20 });
    for (const [id, mix] of scenes) {
      const cap = id.startsWith("mix/") ? 2 : 1;
      const ratios = samples.get(id) ?? [];
      ratios.push(measurePresetTotal(mix, medianRainUnit) / cap);
      samples.set(id, ratios);
    }
  }
  for (const [id, ratios] of samples) {
    const median = [...ratios].sort((a, b) => a - b)[1];
    expect(
      median,
      `${id} measured/cap: ${ratios.join(", ")}`,
    ).toBeLessThanOrEqual(1.25);
  }
}, 180_000);
