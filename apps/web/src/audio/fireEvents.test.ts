// Fire event bus: audio-clock timestamps, order and subscription lifetime.
/// <reference types="bun" />
import { expect, test } from "bun:test";
import type { FireEngineEvent } from "@hold-please/engine";
import type { TimedFireEvent } from "../visuals/fire/events";
import {
  connectFireScene,
  publishFireEvents,
  restartFireEvents,
  subscribeFireEvents,
} from "./fireEvents";

const events: FireEngineEvent[] = [
  { frame: 480, kind: "tick", x: -0.5, amp: 0.2 },
  { frame: 960, kind: "pop", x: 0.1, amp: 0.9 },
  { frame: 960, kind: "collapse", x: 0, amp: 0.6 },
];

test("published events carry frameTime stamps in frame order", () => {
  const received: (readonly TimedFireEvent[])[] = [];
  const stop = subscribeFireEvents((batch) => received.push(batch));
  publishFireEvents(events, 10, 48000);
  stop();
  publishFireEvents(events, 10, 48000);
  expect(received).toHaveLength(1);
  expect(received[0].map((e) => e.kind)).toEqual(["tick", "pop", "collapse"]);
  expect(received[0].map((e) => e.at)).toEqual([
    10 + 480 / 48000,
    10 + 960 / 48000,
    10 + 960 / 48000,
  ]);
});

test("a connected fire scene receives each event at its audio time", () => {
  const calls: [string, number][] = [];
  const stop = connectFireScene({
    event: (e, at) => calls.push([e.kind, at]),
  });
  publishFireEvents(events.slice(0, 1), 2, 24000);
  publishFireEvents([], 2, 24000);
  stop();
  expect(calls).toEqual([["tick", 2 + 480 / 24000]]);
});

test("restartFireEvents notifies connected scenes until they disconnect", () => {
  let restarts = 0;
  const stop = connectFireScene({ event: () => {}, restart: () => restarts++ });
  restartFireEvents();
  stop();
  restartFireEvents();
  expect(restarts).toBe(1);
});
