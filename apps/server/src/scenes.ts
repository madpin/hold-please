// Immutable scene storage, IDs, and retention.

import type { Database } from "bun:sqlite";
import {
  type AnyScene,
  upgradeAnyScene,
  upgradeScene,
} from "@hold-please/scene";

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const DAY = 86_400;
const ROW_CAP = 200_000;
export const SCENE_MAX_BYTES = 8192;
export const SCENE_ID = /^[1-9A-HJ-NP-Za-km-z]{8}$/;

function randomId() {
  let id = "";
  while (id.length < 8) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    for (const byte of bytes) {
      // 232 is the largest multiple of 58 below 256.
      if (byte < 232) id += BASE58[byte % 58];
      if (id.length === 8) break;
    }
  }
  return id;
}

// v2 rows parse as mixes; every other row goes through the v1 upgrade exactly as before.
export function readStoredScene(json: string): AnyScene {
  return isV2Row(json) ? upgradeAnyScene(json) : upgradeScene(json);
}

// Streams and Alexa only render v1 scenes; a v2 row reads as missing there.
export function isV2Row(json: string): boolean {
  return (JSON.parse(json) as { v?: unknown } | null)?.v === 2;
}

export function createSceneStore(db: Database, now: () => number) {
  const seconds = () => Math.floor(now() / 1000);
  const byHash = db.query<{ id: string }, [string]>(
    "SELECT id FROM scenes WHERE hash = ?",
  );
  const byId = db.query<{ scene_json: string; last_seen_at: number }, [string]>(
    "SELECT scene_json, last_seen_at FROM scenes WHERE id = ?",
  );
  const touch = db.query(
    "UPDATE scenes SET last_seen_at = ? WHERE id = ? AND last_seen_at <= ?",
  );
  const count = db.query<{ count: number }, []>(
    "SELECT count(*) AS count FROM scenes",
  );
  const insert = db.query(
    "INSERT INTO scenes (id, hash, schema_v, scene_json, name, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
  );

  const write = db.transaction(
    (hash: string, version: number, json: string, name: string) => {
      const time = seconds();
      const existing = byHash.get(hash);
      if (existing) {
        touch.run(time, existing.id, time - DAY);
        return { id: existing.id, created: false };
      }
      if ((count.get()?.count ?? 0) >= ROW_CAP) return null;
      while (true) {
        const id = randomId();
        if (insert.run(id, hash, version, json, name, time, time).changes) {
          return { id, created: true };
        }
      }
    },
  );

  function load(id: string) {
    if (!SCENE_ID.test(id)) return null;
    const row = byId.get(id);
    if (!row) return null;
    const time = seconds();
    if (row.last_seen_at <= time - DAY) {
      try {
        touch.run(time, id, time - DAY);
      } catch {
        // Best effort: a locked database must not fail the read; a later read retries.
      }
    }
    return row.scene_json;
  }

  return {
    save: write.immediate,
    load,
    loadV1(id: string) {
      const json = load(id);
      return json === null || isV2Row(json) ? null : json;
    },
    prune() {
      db.run("DELETE FROM scenes WHERE last_seen_at < ?", [
        seconds() - 365 * DAY,
      ]);
    },
  };
}

export function startRetention(store: ReturnType<typeof createSceneStore>) {
  store.prune();
  return setInterval(() => {
    try {
      store.prune();
    } catch {
      console.error("Scene retention failed");
    }
  }, DAY * 1000).unref();
}
