// SQLite startup and additive-only schema migrations.

import { Database } from "bun:sqlite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function migrate(db: Database, directory: string) {
  const files = readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const ids = files.map((name) => {
    const match = /^(\d{4})-[\w-]+\.sql$/.exec(name);
    if (!match) throw new Error(`Invalid migration filename: ${name}`);
    return Number(match[1]);
  });
  if (!ids.length || ids.some((id, index) => id <= (ids[index - 1] ?? 0))) {
    throw new Error("Missing migrations or duplicate migration numbers");
  }

  db.transaction(() => {
    const hasHistory = db
      .query(
        "SELECT 1 FROM sqlite_schema WHERE name = 'migrations' AND type = 'table'",
      )
      .get();
    const applied = hasHistory
      ? db
          .query<{ id: number; name: string }, []>(
            "SELECT id, name FROM migrations ORDER BY id",
          )
          .all()
      : [];
    for (const [index, migration] of applied.entries()) {
      if (migration.id !== ids[index] || migration.name !== files[index]) {
        throw new Error(
          `Recorded migration ${migration.id} (${migration.name}) is not a prefix of the available migrations`,
        );
      }
    }

    for (const [index, file] of files.entries()) {
      if (index < applied.length) continue;
      try {
        db.exec(readFileSync(join(directory, file), "utf8"));
        db.run("INSERT INTO migrations VALUES (?, ?, ?)", [
          ids[index],
          file,
          Math.floor(Date.now() / 1000),
        ]);
      } catch (error) {
        throw new Error(
          `Migration ${file} failed: ${(error as Error).message}`,
          { cause: error },
        );
      }
    }
  }).immediate();
}

export function openDatabase(path: string, directory?: string) {
  const bundled = join(import.meta.dir, "migrations");
  const migrations =
    directory ??
    (existsSync(bundled) ? bundled : join(import.meta.dir, "../migrations"));
  const db = new Database(path, { strict: true });
  try {
    try {
      db.exec("PRAGMA busy_timeout=2000");
      const check = db
        .query<{ integrity_check: string }, []>("PRAGMA integrity_check")
        .all();
      if (check.length !== 1 || check[0]?.integrity_check !== "ok") {
        throw new Error(check.map((row) => row.integrity_check).join("; "));
      }
    } catch (error) {
      throw new Error(
        `SQLite integrity check failed for ${path}: ${(error as Error).message}`,
        { cause: error },
      );
    }
    db.exec(
      "PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON",
    );
    migrate(db, migrations);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
