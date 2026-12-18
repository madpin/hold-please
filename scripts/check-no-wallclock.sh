#!/usr/bin/env bash
# Fails when the fire code reads wall-clock time or unseeded randomness, which breaks seed determinism.
# Passes while the fire directories do not exist. `--self-test` checks that a planted violation is caught.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Each pattern tolerates whitespace around the dot and bracket access ('Math["random"]'),
# so 'Math .random', 'globalThis.Math. random()' and 'Date ["now"]' are caught too.
ws='[[:space:]]*'
quote="[\"'\`]"
member() { printf '%s' "$1${ws}(\\.${ws}$2|\\[${ws}${quote}$2${quote}${ws}\\])"; }
patterns=(
  -e "$(member Math random)"
  -e "$(member Date now)"
  -e "$(member performance now)"
  -e "new[[:space:]]+Date${ws}(\\(|[;,)]|\$)"
  -e 'getRandomValues|randomUUID'
)

scan() {
  local base="$1"
  shift
  local found=0
  local dir
  for dir in "$@"; do
    [ -d "$base/$dir" ] || continue
    if grep -rnE --include='*.ts' --include='*.tsx' --include='*.mts' "${patterns[@]}" "$base/$dir"; then found=1; fi
  done
  return "$found"
}

dirs=(packages/engine/src/fire packages/scene/src/fire)

if [ "${1:-}" = "--self-test" ]; then
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  for dir in "${dirs[@]}"; do mkdir -p "$tmp/$dir"; done
  scan "$tmp" "${dirs[@]}" || { echo "self-test failed: clean tree reported" >&2; exit 1; }
  # Planted forms that must be caught, then benign code that must not be.
  planted=(
    'Math.random()' 'Date.now()' 'performance.now()' 'new Date()'
    'Math .random()' 'Math. random()' 'Math . random ()' 'Date .now()'
    'Date. now()' 'performance .now()' 'performance. now()' 'new Date ()'
    'new  Date()' 'new Date;' 'new Date(Date.UTC(2020, 0))' 'globalThis.Math.random()'
    'globalThis.Math. random()' 'Math["random"]()' "Math['random']()"
    'Math [ `random` ]()' 'Date["now"]()' "performance['now']()"
    'crypto.getRandomValues(a)' 'crypto.randomUUID()'
  )
  for call in "${planted[@]}"; do
    echo "export const t = $call;" >"$tmp/${dirs[1]}/planted.ts"
    if scan "$tmp" "${dirs[@]}" >/dev/null; then
      echo "self-test failed: $call not caught" >&2
      exit 1
    fi
  done
  for ok in 'Math.floor(1.5)' 'Math.max(1, 2)' 'Math["floor"](1)' 'const randomness = 1'; do
    echo "export const t = $ok;" >"$tmp/${dirs[1]}/planted.ts"
    scan "$tmp" "${dirs[@]}" >/dev/null || { echo "self-test failed: $ok flagged" >&2; exit 1; }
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
