import { expect, test } from "bun:test";
import { capacityRetrySec } from "./streamPlayer";

test("parses Retry-After seconds, dates and junk", () => {
  expect(capacityRetrySec("20")).toBe(20);
  expect(capacityRetrySec(null)).toBe(30);
  expect(capacityRetrySec("soon")).toBe(30);
  expect(capacityRetrySec("99999")).toBe(600);
  expect(
    capacityRetrySec(new Date(1_000_000 + 12_000).toUTCString(), 1_000_000),
  ).toBe(12);
});
