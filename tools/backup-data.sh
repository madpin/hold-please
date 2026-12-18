#!/bin/sh
# Online backup of the hold-please SQLite database.
#
# Usage: tools/backup-data.sh [DEST_DIR]
#   DATA_DIR  directory holding hold-please.db (default /data)
#   DEST_DIR  where the copy goes (default $DATA_DIR/backups)
#
# Uses SQLite's online backup, safe while the server is running (WAL mode):
# no stop or lock is needed and the copy is a consistent single file.
# Copy the result off the volume. To restore, stop the app (every database
# user), move hold-please.db, hold-please.db-wal and hold-please.db-shm aside
# together, then install the backup as hold-please.db.
#
# Production: the Dokploy app mounts DATA_DIR as a volume. A Dokploy volume
# backup on that volume runs daily and uploads to S3-compatible object storage
# (Cloudflare R2). Take a manual run of this script before any deploy that
# changes the storage format. A Dokploy volume backup is only a consistent
# recovery point with its "Turn off Container" setting enabled.
set -eu
DATA_DIR="${DATA_DIR:-/data}"
DEST_DIR="${1:-$DATA_DIR/backups}"
DB="$DATA_DIR/hold-please.db"
[ -f "$DB" ] || { echo "no database at $DB" >&2; exit 1; }
command -v sqlite3 >/dev/null 2>&1 || { echo "sqlite3 is required" >&2; exit 1; }
mkdir -p "$DEST_DIR"
OUT="$DEST_DIR/hold-please-$(date -u +%Y%m%dT%H%M%SZ).db"
# The sqlite3 shell parses dot-command arguments itself: inside double quotes
# a backslash escapes the next character, so escape \ and " in the path.
QOUT=$(printf '%s' "$OUT" | sed 's/[\\"]/\\&/g')
sqlite3 "$DB" ".backup \"$QOUT\""
sqlite3 "$OUT" "PRAGMA integrity_check;" | grep -qx ok || { echo "integrity check failed: $OUT" >&2; exit 1; }
echo "$OUT"
