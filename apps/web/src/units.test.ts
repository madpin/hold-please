// Player value formatting.
import { expect, test } from "bun:test";
import { quantity, sliderValue } from "./units";

test("rate labels agree with their displayed precision", () => {
  expect(quantity(0.99, "strikes/min", 1)).toBe("1 strike/min");
  expect(sliderValue("thunder.rate", 1.01, "strikes/min")).toBe(
    "1.01 strikes/min",
  );
  expect(quantity(0.7, "strikes/min", 1)).toBe("0.7 strikes/min");
});
test("physical units and normalized controls", () => {
  expect(quantity(1, "min")).toBe("1 min");
  expect(quantity(1, "s")).toBe("1 s");
  expect(sliderValue("rain.distance", 0, "")).toBe("2 m");
  expect(sliderValue("thunder.roll", 0.62, "")).toBe("62%");
  expect(sliderValue("surfaces.water", 0.45, "weight")).toBe("45%");
});
