import { expect, test } from "bun:test";
import { createEvents } from "./events";

test("collapse is sampled once per frame throughout its visible lifetime", () => {
  const events = createEvents();
  const collapse = { kind: "collapse", frame: 100, amp: 0.8, x: 0 } as const;
  events.event(collapse, 2);
  events.event(collapse, 2);
  expect(events.sample(1)).toHaveLength(0);
  expect(events.sample(2)).toEqual([{ ...collapse, at: 2 }]);
  expect(events.sample(6)).toHaveLength(0);
});
