// SQLite scene retention and ID collision tests.

import { expect, jest, spyOn, test } from "bun:test";
import { openDatabase } from "./database";
import { createSceneStore, startRetention } from "./scenes";

const DAY = 86_400_000;

test("retention runs at boot and daily, preserving scenes exactly 365 days old", () => {
  using db = openDatabase(":memory:");
  let now = 400 * DAY;
  const cutoff = (now - 365 * DAY) / 1000;
  db.run(
    "INSERT INTO scenes VALUES ('12345678', 'old', 1, '{}', 'Rain', 0, ?), ('87654321', 'edge', 1, '{}', 'Rain', 0, ?)",
    [cutoff - 1, cutoff],
  );
  jest.useFakeTimers();
  const timer = startRetention(createSceneStore(db, () => now));
  try {
    expect(timer.hasRef()).toBe(false);
    const ids = () => db.query("SELECT id FROM scenes ORDER BY id").values();
    expect(ids()).toEqual([["87654321"]]);
    now += DAY;
    jest.advanceTimersByTime(DAY - 1);
    expect(ids()).toEqual([["87654321"]]);
    jest.advanceTimersByTime(1);
    expect(ids()).toEqual([]);
  } finally {
    clearInterval(timer);
    jest.useRealTimers();
  }
});

test("a failed last_seen_at touch does not fail the read", () => {
  using db = openDatabase(":memory:");
  db.run(
    "INSERT INTO scenes VALUES ('12345678', 'hash', 1, '{\"v\":1}', 'Rain', 0, 0)",
  );
  db.run(
    "CREATE TRIGGER block_touch BEFORE UPDATE ON scenes BEGIN SELECT RAISE(ABORT, 'database is locked'); END",
  );
  const store = createSceneStore(db, () => 400 * DAY);
  expect(store.load("12345678")).toBe('{"v":1}');
  expect(db.query("SELECT last_seen_at FROM scenes").values()).toEqual([[0]]);
});

test("retries a collision without replacing the existing scene", () => {
  using db = openDatabase(":memory:");
  db.run(
    "INSERT INTO scenes VALUES ('11111111', 'existing', 1, '{}', 'Rain', 0, 0)",
  );
  let fill = 0;
  const random = spyOn(crypto, "getRandomValues").mockImplementation(
    (array) => {
      (array as Uint8Array).fill(fill++);
      return array;
    },
  );
  try {
    const store = createSceneStore(db, () => 0);
    expect(store.save("fresh", 1, "{}", "Rain")).toEqual({
      id: "22222222",
      created: true,
    });
    expect(
      db.query("SELECT id, hash FROM scenes ORDER BY id").values(),
    ).toEqual([
      ["11111111", "existing"],
      ["22222222", "fresh"],
    ]);
  } finally {
    random.mockRestore();
  }
});
