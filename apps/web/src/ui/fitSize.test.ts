// Title sizing tests.
import { expect, test } from "bun:test";
import { fitSize } from "./fitSize";

test("fits within the title size range", () => {
  expect(
    [0, 100, 200, 400].map((width) => fitSize(width, 120, 16, 30)),
  ).toEqual([30, 30, 18, 16]);
});
