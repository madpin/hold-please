// SQLite startup, migration history, and corruption tests.

import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "./database";

const initial = join(import.meta.dir, "../migrations/0001-initial.sql");

test("creates the schema with the required SQLite settings", () => {
  using db = openDatabase(":memory:");
  for (const [pragma, expected] of [
    ["journal_mode", "memory"],
    ["synchronous", 2],
    ["foreign_keys", 1],
    ["busy_timeout", 2000],
  ] as const) {
    expect(db.query(`PRAGMA ${pragma}`).values()).toEqual([[expected]]);
  }
  expect(
    db
      .query(
        "SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name",
      )
      .values(),
  ).toEqual([["llm_usage"], ["migrations"], ["scenes"]]);
});

test("reopens idempotently and upgrades an older database without rerunning 0001", () => {
  const directory = mkdtempSync(join(tmpdir(), "hp-migrations-"));
  const path = join(directory, "hold-please.db");
  try {
    copyFileSync(initial, join(directory, "0001-initial.sql"));
    {
      using db = openDatabase(path, directory);
      expect(db.query("PRAGMA journal_mode").values()).toEqual([["delete"]]);
      db.run("INSERT INTO llm_usage (day) VALUES ('2026-12-17')");
      db.run("UPDATE migrations SET applied_at = 1");
    }
    {
      using db = openDatabase(path, directory);
      expect(db.query("SELECT applied_at FROM migrations").values()).toEqual([
        [1],
      ]);
    }
    writeFileSync(
      join(directory, "0002-additive.sql"),
      "ALTER TABLE llm_usage ADD COLUMN extra INTEGER DEFAULT 7;",
    );
    using upgraded = openDatabase(path, directory);
    expect(
      upgraded.query("SELECT id, name FROM migrations ORDER BY id").values(),
    ).toEqual([
      [1, "0001-initial.sql"],
      [2, "0002-additive.sql"],
    ]);
    expect(upgraded.query("SELECT * FROM llm_usage").values()).toEqual([
      ["2026-12-17", 0, 7],
    ]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a failing migration rolls back all pending migrations and aborts startup", () => {
  const directory = mkdtempSync(join(tmpdir(), "hp-migrations-"));
  const path = join(directory, "hold-please.db");
  try {
    openDatabase(path).close();
    copyFileSync(initial, join(directory, "0001-initial.sql"));
    writeFileSync(
      join(directory, "0002-additive.sql"),
      "CREATE TABLE extra (id INTEGER);",
    );
    writeFileSync(
      join(directory, "0003-failing.sql"),
      "CREATE TABLE partial (id INTEGER); INVALID SQL;",
    );
    expect(() => openDatabase(path, directory)).toThrow(
      "Migration 0003-failing.sql failed",
    );
    using db = new Database(path);
    expect(db.query("SELECT id FROM migrations").values()).toEqual([[1]]);
    expect(
      db
        .query(
          "SELECT name FROM sqlite_schema WHERE name IN ('extra', 'partial')",
        )
        .all(),
    ).toEqual([]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test.each([
  "INSERT INTO migrations VALUES (2, '0002-newer.sql', 1)",
  "UPDATE migrations SET name = '0001-different.sql'",
  "UPDATE migrations SET id = 2",
])("rejects migration history outside the available prefix (%s)", (sql) => {
  const directory = mkdtempSync(join(tmpdir(), "hp-migrations-"));
  const path = join(directory, "hold-please.db");
  try {
    {
      using db = openDatabase(path);
      db.run(sql);
    }
    expect(() => openDatabase(path)).toThrow(
      "is not a prefix of the available migrations",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("the Bun server exits nonzero before listening when SQLite is corrupt", async () => {
  const directory = mkdtempSync(join(tmpdir(), "hp-corrupt-"));
  try {
    writeFileSync(join(directory, "hold-please.db"), "invalid SQLite bytes");
    const result = Bun.spawn(
      [process.execPath, join(import.meta.dir, "server.ts")],
      {
        env: {
          ...process.env,
          NODE_ENV: "test",
          DATA_DIR: directory,
          SECRET: Buffer.alloc(32).toString("base64"),
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [exit, stdout, stderr] = await Promise.all([
      result.exited,
      result.stdout.text(),
      result.stderr.text(),
    ]);
    expect(exit).toBe(1);
    expect(stdout).not.toContain("listening");
    expect(JSON.parse(stderr)).toEqual({ event: "error", error: "Error" });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
