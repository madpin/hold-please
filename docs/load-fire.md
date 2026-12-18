# Fire load test and end-to-end check

## Purpose

`tools/load-test.ts` measures CPU, memory, stream health and the `at_capacity` behaviour of one container under fire-only, rain-only and rain+fire broadcasts. `tests/e2e/fire-e2e.ts` checks save, share, read and stream with `FIRE_ENABLED` on and off. The load result decides `MAX_RENDER_UNITS` for production.

## Capacity constants

- `FIRE_COST` (`packages/scene/src/fire/cost.ts`): render units one audible fire layer costs. Currently 1.0.
- `renderCost(mix)`: units of the audible layers of a mix (rain 1, fire `FIRE_COST`; muted layers, or non-solo layers when a solo exists, cost 0). The server charges `max(0.1, renderCost)` for a v2 mix and 1 for a v1 scene.
- `MAX_RENDER_UNITS`: ceiling for the sum of `renderCost` over active broadcasts. Unset, it equals `MAX_RENDERS`. A join that would pass it gets 503 `at_capacity` with `Retry-After: 30`. Listeners on an existing broadcast cost nothing.

## Procedure

Build and start a container limited to one core and 256 MiB (the production envelope under test):

```sh
docker build -t hold-please:load .
docker run -d --name hp-load --cpus 1 --memory 256m \
  -p 127.0.0.1:3000:3000 \
  -e PUBLIC_URL=http://127.0.0.1:3000 \
  -e SECRET="$(openssl rand -base64 32)" \
  -e FIRE_ENABLED=1 -e MAX_RENDER_UNITS=3 \
  -v hp-load-data:/data hold-please:load
```

Run the tool (ratio is rain-only : fire-only : rain+fire; the report goes to `--out`, with a `.json` and a `-stats.csv` beside it):

```sh
STATS="docker stats --no-stream --format '{{.CPUPerc}}, {{.MemUsage}}' hp-load"

# Fire only, two broadcasts (2 of 3 units); the probe opens a rain+fire mix (cost 2) and expects 503
bun tools/load-test.ts --base http://127.0.0.1:3000 --duration 300 --hold 300 \
  --streams-broadcasts 2 --mix-ratio 0:1:0 --max-render-units 3 \
  --capacity-probe --stats-cmd "$STATS" --out .out/load-fire.md

# Rain+fire mix: one rain+fire (2 units) and one fire (1 unit)
bun tools/load-test.ts --base http://127.0.0.1:3000 --duration 300 --hold 300 \
  --streams-broadcasts 2 --mix-ratio 0:1:1 --max-render-units 3 \
  --capacity-probe --stats-cmd "$STATS" --out .out/load-mix.md

# Rain only (today's behaviour)
bun tools/load-test.ts --base http://127.0.0.1:3000 --duration 300 --hold 300 \
  --streams-broadcasts 3 --max-render-units 3 --stats-cmd "$STATS" \
  --out .out/load-rain.md
```

New options: `--mix-ratio R:F:B` (default `1:0:0`), `--max-render-units N` (default `--max-renders`; informational), `--cpu-budget` (default 80, percent of one core) and `--mem-budget-mib` (default 256). The tool saves its own scenes (a distinct seed per broadcast) and reports `feature_disabled` when the server runs with `FIRE_ENABLED=0`. `--mix-ratio` with fire cannot be combined with `--scenes`. The CPU and memory checks are informational and do not fail the run.

The capacity probe opens a mix whose cost exceeds the units left and expects 503 `at_capacity` with `Retry-After`. If no mix is that expensive, it opens a rain scene and expects 200.

Remove the container afterwards: `docker rm -f hp-load; docker volume rm hp-load-data`.

## Results

Container `--cpus 1 --memory 256m`, `FIRE_ENABLED=1`, 2 listeners per broadcast (half MP3, half Opus), 110 s hold, `FIRE_COST` 1.0, image built from this branch on top of `65525b8`, run 2026-12-18 on a laptop under load (host load average 5 to 20; peaks are single `docker stats` samples after the first 30 s, so they are noisy). CPU and memory are the median of 3 runs (mix15 and mix20: 2 runs; the third aborted on failed health checks). Steady rates: MP3 about 16,000 B/s, Opus about 10,370 B/s, matching 128 kbps and the Opus target in every run that completed.

| Run | Mix (rain:fire:both) | Broadcasts | Cost sum | MAX_RENDER_UNITS | CPU mean % | CPU peak % | Memory MiB | Probe | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| rain8 | 1:0:0 | 8 | 8 | 16 | 36.5 | 53 | 120 | not run | pass |
| fire8 | 0:1:0 | 8 | 8 | 16 | 32.8 | 40.7 | 150 | not run | pass |
| both4 | 0:0:1 | 4 | 8 | 16 | 28.0 | 36 | 108 | not run | pass |
| both5 | 0:0:1 | 5 | 10 | 16 | 29.1 | 51 | 118 | not run | pass |
| mix5 | 2:1:2 | 5 | 7 | 16 | 26.7 | 36 | 109 | not run | pass |
| rain16 | 1:0:0 | 16 | 16 | 40 | 75 | 81 | 159 | not run | at the 80 % line |
| both8 | 0:0:1 | 8 | 16 | 40 | 44 | 67 | 152 | not run | pass |
| mix15 | 2:1:2 | 15 | 21 | 40 | 75 | 96 | 200 | not run | over the 80 % line |
| mix20 | 2:1:2 | 20 | 28 | 40 | 102 | 112 | 220 (max 230) | not run | saturated: throughput and content-type checks fail |
| probe12 | 0:1:0 | 12 | 12 | 12 | 54.8 | 83.7 | 183 | 503 `at_capacity`, `Retry-After: 30` | pass (single run) |

A fire-only broadcast costs about 0.9 of a rain broadcast; rain+fire about 1.3 to 1.4. `FIRE_COST` 1.0 is therefore slightly conservative for fire alone and close for the combination, so it stays.

Capacity probe: with 12 fire broadcasts open (12 of 12 units), a new rain scene gets 503 `at_capacity` with `Retry-After: 30`.

### Recommendation

- Production at one core: `MAX_RENDER_UNITS=12`. Steady CPU mean stays near or below 75 % up to 16 units (both8 mean 44 %, peak 67 %; rain16 mean 75 %, peak 81 %) and 21 units peaks at 96 %; 12 units keeps the mean around 55 % with margin for host noise. A single sample touched 84 % in the 12-unit probe. `MAX_RENDERS` stays as it is.
- `FIRE_COST` stays 1.0.
- MP3 stays at 128 kbps (160 kbps was not measured).

### Caveats

- The tool does not report stream underruns; throughput near the nominal rate is the only signal.
- Numbers come from a loaded laptop in Docker, not from the production host.
- `--max-render-units` falls back to `--max-renders` when not given and only sets the probe's expectation; the server enforces its own `MAX_RENDER_UNITS`.

## End-to-end script

```sh
bun tests/e2e/fire-e2e.ts --base http://127.0.0.1:3000 --flag on
bun tests/e2e/fire-e2e.ts --base http://127.0.0.1:3000 --flag off
```

`--flag` states what the server is configured with. `--origin URL` sets the `Origin` header when the server's `PUBLIC_URL` differs from `--base`; `--seconds N` sets the length of each stream check (default 5). Each check prints `PASS` or `FAIL`; the exit code is 0 only if all pass. The script needs only Bun and runs in the CI `docker` job against two containers.
