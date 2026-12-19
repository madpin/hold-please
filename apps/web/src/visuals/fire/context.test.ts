import { expect, test } from "bun:test";
import { watchContext } from "./context";

test("fire context loss prevents default and rebuilds once per restoration", () => {
  const canvas = new EventTarget();
  let driverLost = false;
  let disposals = 0;
  let rebuilds = 0;
  const context = watchContext(
    canvas,
    { isContextLost: () => driverLost },
    () => disposals++,
    () => rebuilds++,
  );
  for (let i = 1; i <= 2; i++) {
    driverLost = true;
    expect(context.lost).toBe(true);
    for (let repeat = 0; repeat < 2; repeat++) {
      const event = new Event("webglcontextlost", { cancelable: true });
      expect(canvas.dispatchEvent(event)).toBe(false);
    }
    expect(disposals).toBe(i);
    driverLost = false;
    expect(context.lost).toBe(true);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(context.lost).toBe(false);
    expect(rebuilds).toBe(i);
  }
  context.destroy();
  expect(
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true })),
  ).toBe(true);
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(disposals).toBe(2);
  expect(rebuilds).toBe(2);
});
