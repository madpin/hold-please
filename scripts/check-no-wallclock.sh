#!/usr/bin/env bash
# Fails when the fire code reads wall-clock time or unseeded randomness, which breaks seed determinism.
# Passes while the fire directories do not exist. `--self-test` checks that a planted violation is caught.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pattern='Math\.random|Date\.now|performance\.now|new Date\('

scan() {
  local base="$1"
  shift
  local found=0
  local dir
  for dir in "$@"; do
    [ -d "$base/$dir" ] || continue
    if grep -rnE --include='*.ts' "$pattern" "$base/$dir"; then found=1; fi
  done
  return "$found"
}

dirs=(packages/engine/src/fire packages/scene/src/fire)

if [ "${1:-}" = "--self-test" ]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  for dir in "${dirs[@]}"; do mkdir -p "$tmp/$dir"; done
  scan "$tmp" "${dirs[@]}" || { echo "self-test failed: clean tree reported" >&2; exit 1; }
  for call in 'Math.random()' 'Date.now()' 'performance.now()' 'new Date()'; do
    echo "export const t = $call;" >"$tmp/${dirs[1]}/planted.ts"
    if scan "$tmp" "${dirs[@]}" >/dev/null; then
      echo "self-test failed: $call not caught" >&2
      exit 1
    fi
  done
  echo "check-no-wallclock self-test ok"
  exit 0
fi

existing=0
for dir in "${dirs[@]}"; do [ -d "$root/$dir" ] && existing=1; done
if [ "$existing" = 0 ]; then
  echo "check-no-wallclock: no fire directories yet, nothing to check"
  exit 0
fi
if scan "$root" "${dirs[@]}"; then
  echo "check-no-wallclock: ok"
else
  echo "check-no-wallclock: wall-clock or unseeded random use found above" >&2
  exit 1
fi
