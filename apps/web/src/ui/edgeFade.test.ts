// Horizontal mask boundary tests.
import { expect, test } from "bun:test";
import { edgeFade } from "./edgeFade";

test("fades only the hidden portion of each edge", () => {
  expect(edgeFade(0, 100, 100)).toEqual({ left: 0, right: 0 });
  expect(edgeFade(0, 100, 160)).toEqual({ left: 0, right: 20 });
  expect(edgeFade(55, 100, 160)).toEqual({ left: 20, right: 5 });
  expect(edgeFade(60, 100, 160)).toEqual({ left: 20, right: 0 });
});
