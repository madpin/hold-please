# hold-please

Procedural, highly configurable background sounds. The first scene is rain.

Live at https://hold-please.madpin.dev. Design: [docs/design.md](docs/design.md).

MIT licensed.

## Development

Use Bun 1.4.2.

```sh
bun install --frozen-lockfile
bun run dev
bun run lint
bun run typecheck
bun test
bun run render drizzle-leaves --sec 20 --out rain.wav
bun run bench
bun run build
```

Open the Vite dev page at http://localhost:5173. The server defaults to port 3000.

| Variable                  | Default                                                                                          | Purpose                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `PORT`                    | `3000`                                                                                           | HTTP port                                                                               |
| `PUBLIC_URL`              | Local server URL in development                                                                  | Public HTTP(S) base URL, required in production                                         |
| `DATA_DIR`                | `/data` (`.data/` with the dev command)                                                          | Writable data directory                                                                 |
| `TRUST_PROXY_HOPS`        | `1`                                                                                              | Trusted proxies in front of the app (`2` for Cloudflare + Traefik). `0` uses the socket |
| `SECRET`                  | Generated in development                                                                         | Base64-encoded 32-byte key, required in production                                      |
| `NODE_ENV`                | `development`                                                                                    | Set to `production` in the container                                                    |
| `OPENROUTER_API_KEY`      | Unset                                                                                            | Optional server fallback key                                                            |
| `LLM_FALLBACK_DAILY`      | `40`                                                                                             | Shared OpenRouter upstream requests per UTC day, including retries                      |
| `LLM_MODELS`              | `nvidia/nemotron-3.5-super-vl:free,z-ai/glm-5.3:free,google/gemma-4-31b-it:free,openrouter/free` | Ordered, comma-separated model names                                                    |
| `ALLOW_PRIVATE_LLM_HOSTS` | `0`                                                                                              | Set to 1 to allow private custom LLM hosts and addresses in trusted setups              |
| `MAX_RENDERS`             | `2`                                                                                              | Concurrent stream broadcasts. Set to 0 to disable streaming                             |
| `ALEXA_ENABLED`           | `0`                                                                                              | Set to `1` to enable the Alexa custom-skill endpoint                                    |
| `ALEXA_SKILL_ID`          | Unset                                                                                            | Required when enabled, begins with `amzn1.ask.skill.`                                   |
| `STREAM_OPUS`             | `1`                                                                                              | Enables the Ogg Opus stream. Set to 0 to return 406 for `?f=opus`                       |
| `MAX_LISTENERS`           | `50`                                                                                             | Concurrent listeners per broadcast                                                      |
| `TIMELINE_CACHE_ENTRIES`  | `256`                                                                                            | Maximum director chunks in the shared LRU. Zero disables caching.                       |
| `TIMELINE_CACHE_BYTES`    | `5242880`                                                                                        | Total serialized bytes allowed in the director LRU. Zero disables caching.              |

The LLM session cookie uses `Secure` when `PUBLIC_URL` is HTTPS. Local HTTP development omits that attribute.

Behind Traefik alone, keep `TRUST_PROXY_HOPS=1`. If a proxy such as Cloudflare sits in front of Traefik, use `2`; run without any proxy with `0`, otherwise clients can spoof `X-Forwarded-For` and evade rate limits.

## Alexa

Play a preset or describe a rain scene on your Echo. See the [private skill setup](alexa/README.md) for deployment and device testing.

## API

| Method and path               | Request                                                                             | Response and limits                                                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/director/timeline` | JSON `{dv, slice: {seed, evolution, arcMin, loop}, fromSec, durSec}` with `X-HP: 1` | `200 TimelineChunk` with `dv`, `ETag` and `Cache-Control: no-store`. `409 director_version` on version mismatch. 1 KB request body, 120 requests/min per IP, 0.001–600 s duration. |

## Container

```sh
docker build -t hold-please:test .
docker run --rm -p 3000:3000 -v hp-data:/data \
  -e PUBLIC_URL=http://localhost:3000 \
  -e SECRET="$(openssl rand -base64 32)" hold-please:test
```

In Dokploy, set `PUBLIC_URL=https://hold-please.madpin.dev`, provide a persistent
`SECRET`, and mount the named volume `hp-data` at `/data`. The process runs as
UID and GID 1000. A new named volume inherits the image directory ownership.
For an existing root-owned volume, stop the app and provision ownership once.

```sh
docker run --rm --user 0:0 -v hp-data:/data --entrypoint chown \
  hold-please:test -R 1000:1000 /data
```

To measure the extra CPU for Opus, use a saved scene ID and run these in two terminals.

```sh
docker stats CONTAINER
bun apps/server/scripts/stream-tier-bench.ts BASE_URL SCENE_ID 1 1 60
```

The benchmark runs a 60-second MP3-only phase, adds one Opus listener to the same
scene for another 60 seconds, and prints active listener counts and bytes per
second. Compare steady CPU readings after the startup burst in each phase.

## Layout

- `packages/engine` holds the audio engine entry point.
- `packages/scene` defines scene parameters, validation, presets, and hashing.
- `apps/web` builds the React page with Vite.
- `apps/server` serves the built page and health endpoint with Hono.
