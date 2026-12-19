import { expect, test } from "bun:test";
import { retryLabel, secondsLeft } from "./notices";

test("counts down to zero and never goes negative", () => {
  expect(secondsLeft(20_000, 0)).toBe(20);
  expect(secondsLeft(20_000, 19_100)).toBe(1);
  expect(secondsLeft(20_000, 25_000)).toBe(0);
  expect(retryLabel(7)).toBe("Retry in 7");
  expect(retryLabel(0)).toBe("Retry");
});
