// Q2 engine totals over 20 seconds against a same-process rainUnit.
import { expect, test } from "bun:test";
import { FIRE_PRESETS, MIX_PRESETS } from "../../packages/scene/src/index";
import { measurePresetTotal } from "../../tools/fire-bench";
import { measureRainUnit } from "../../tools/rain-unit";

test("fire and rain+fire preset totals fit their CPU budgets with 25% margin", () => {
  const { medianRainUnit } = measureRainUnit({ runs: 1, seconds: 20 });
  for (const [id, mix] of Object.entries({ ...FIRE_PRESETS, ...MIX_PRESETS })) {
    const cap = id.startsWith("mix/") ? 2 : 1;
    const cost = measurePresetTotal(mix, medianRainUnit);
    expect(cost / cap, id).toBeLessThanOrEqual(1.25);
  }
}, 90_000);
