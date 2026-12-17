// Lightning topology and seed stability.
import { expect, test } from "bun:test";
import { makeBolt } from "./bolt";

test("seeds reproduce the entire forked channel", () => {
  expect(makeBolt(0.4, 2)).toEqual(makeBolt(0.4, 2));
  expect(makeBolt(0.4, 2)).not.toEqual(makeBolt(0.4, 3));
});
test("branches descend from main vertices within the sky grid", () => {
  const counts = new Set<number>();
  for (let seed = 0; seed < 100; seed++) {
    const { main, branches } = makeBolt(seed % 2 ? 1 : -1, seed);
    counts.add(branches.length);
    expect(main.length).toBe(17);
    for (const { row, x } of branches) {
      expect(x.length).toBe(5);
      expect(row - x.length + 1).toBeGreaterThanOrEqual(0);
      expect(row).toBeLessThan(17);
      expect(x[0]).toBe(main[row]);
    }
    for (const path of [main, ...branches.map((b) => b.x)])
      for (const x of path) expect(x >= 0 && x <= 1).toBe(true);
  }
  expect([...counts].sort()).toEqual([1, 2]);
});
