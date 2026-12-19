<div align="center">

# hold-please

**Rain that never loops.** Procedural rain, thunder and wind, synthesised live in your browser. Every drop, every roll of thunder, every gust is computed on the fly, not played back from a recording.

[![CI](https://github.com/madpin/hold-please/actions/workflows/ci.yml/badge.svg)](https://github.com/madpin/hold-please/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/madpin/hold-please)](LICENSE)
![Bun 1.4.2](https://img.shields.io/badge/runtime-Bun%201.4.2-f9f1e1?logo=bun&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)

### [▶ Listen live: hold-please.madpin.dev](https://hold-please.madpin.dev)

<img src="docs/images/readme/hero.webp" alt="Rain streaking down a window at night while a bolt of lightning forks across the sky behind the glass" width="920">

</div>

---

## Why

Rain recordings loop, and you notice the loop. hold-please builds the rain from physics-flavoured models instead: drops of different sizes landing on different surfaces, a distant rain bed, wind, room acoustics, and a "director" that slowly evolves the weather so it never repeats. Move a slider and the storm changes under your fingers.

- Open the page, press play, get rain for as long as you want.
- Tune everything: how far away it is, what it falls on, where you are standing, how often it thunders.
- Take it with you: share a link, stream it as MP3 or Opus, or ask an Echo for it.

<div align="center">
<img src="docs/images/readme/storm.webp" alt="A short looping clip of a rainy window at night, with two lightning flashes lighting up the clouds" width="720">
</div>

## Features

**Sound** (all of it synthesised, no samples)

- Rain built from individual drops, with intensity, distance, drop size, variability, stereo width and closeness.
- Nine drop surfaces: water, plants, asphalt, window, metal, canvas, umbrella, wood and gutter.
- Thunder with a strike rate of up to 60 per minute, a distance of 0.1 to 40 km, spread, power and rumble, and a choice of realistic or compressed sound delay.
- Wind with speed, gustiness, direction, howl and rustle.
- Where you listen from: open air, porch, indoors, car or tent, with a room model, temperature and reverb.
- A director that evolves the weather (static, building, passing or random) over an arc of 5 to 180 minutes, optionally looping.
- A sleep timer that fades the storm out.

**Visuals**

- A WebGL scene per preset: rain on glass, lightning with bloom, and a flash limiter that keeps strikes within the WCAG three-flashes-per-second guideline.
- Quality tiers that adapt to the device, and reduced-motion support.
- An immersive mode that hides the controls.

**Sharing and control**

- Share links (`/s/<id>`) and **My mixes** on your device.
- Describe a scene in words ("rain on a quiet city street") through your own OpenRouter account or any OpenAI-compatible endpoint.
- Keyboard: `Space` play or pause, `H` hide the interface, `T` preview a strike, `M` mute, `[` and `]` change preset.
- Background playback with lock-screen controls.

**Everywhere else**

- Live MP3 and Ogg Opus streams of any saved scene.
- An Alexa custom skill.

## Presets

Nine presets, each with its own picture and its own sound. Everything below is the same engine with different settings.

<div align="center">
<img src="docs/images/readme/gallery-desktop.webp" alt="A three by three grid of desktop screenshots: drizzle on leaves, tin roof at night, window storm, distant thunderstorm, tent downpour, car rain, forest after rain, city street at night and porch summer storm" width="920">
</div>

It works on a phone too.

<div align="center">
<img src="docs/images/readme/gallery-mobile.webp" alt="Five phone screenshots in a row: tin roof at night, window storm, distant thunderstorm, forest after rain and city street at night" width="920">
</div>

## Fireplace

A second scene: a procedural fireplace, generated like the rain. The crackle, roar, flue and room are synthesised live in the browser, and a WebGL2 renderer draws a lit room with the fire as its light. Nothing is sampled.

<div align="center">
<img src="docs/images/readme/fire-wood-hearth.webp" alt="A wood fire burning in a stone hearth in a dim living room, lit by the flames" width="720">
<img src="docs/images/readme/fire-hearth-rain.webp" alt="The same hearth beside a window with rain running down the glass at night" width="720">
</div>

- Fuels: wood (six species, with moisture, resin and log size), gas, coal and electric, blended continuously.
- 17 fire presets and 5 mixes (fire with rain), including campfire, stove, candle, torch, forge and sauna stove.
- Fire layered with rain: "fire inside, rain on the window", each layer with its own gain, mute and solo.
- A director gives the fire a life (kindling, roaring, embers, logs added, collapses) and a sleep burn-down; a Dim mode darkens the room for the night.
- Distance, intensity, crackle, size, draft, housing and room, plus foley (poker, kettle, clock, cat purr).
- Share links, My mixes, the prompt bar, MP3 and Opus streams and the Alexa skill cover it. The fire stage has an accessible description.

The fireplace is off by default. Set `FIRE_ENABLED=1` to enable it. Rain-only behaviour is unchanged with the flag off. Fire streams cost render units; `MAX_RENDER_UNITS=12` is recommended at 1 CPU and 256 MiB (`docs/load-fire.md`).

Limits, stated plainly: the audio was tuned by measurement and never by listening, with no field recordings; the visuals were scored 5 to 7 of 10 by a small vision model and the picture is stylised, not photographic; phone performance was never measured on a device; the picture follows the parameters, not the director's burn cycle. The full list is in [docs/fireplace.md](docs/fireplace.md) section 11 and the [v1.1.0 notes](docs/release-notes/v1.1.0.md).

## Controls

The panel groups the settings by what you would change them for. Presets are a starting point; every slider is live.

<div align="center">
<img src="docs/images/readme/controls.webp" alt="Four views of the control panel side by side: Rain, Surfaces, Thunder and Environment, each with sliders and labelled values" width="920">
</div>

## How it works

```mermaid
flowchart TB
  subgraph Browser
    UI["React UI and<br/>WebGL visuals"]
    DIR["Director<br/>(packages/scene)"]
    WK["AudioWorklet<br/>(packages/engine)"]
    UI --> DIR --> WK
  end

  subgraph Server["Bun + Hono server"]
    direction LR
    API["REST API<br/>SQLite scenes"]
    NL["/api/nl"]
    TL["Director timeline<br/>(shared, cached)"]
    RND["Broadcast renderer<br/>(packages/engine)"]
    ENC["MP3 and Opus<br/>encoders"]
    TL --> RND --> ENC
  end

  LLM["OpenRouter or any<br/>OpenAI-compatible LLM"]
  PLAYERS["Players, Alexa,<br/>any audio app"]

  UI <-->|"save and share"| API
  UI -->|"describe a scene"| NL
  DIR <-->|"timeline chunks"| TL
  NL --> LLM
  ENC -->|"/stream/:id"| PLAYERS
```

- **One DSP engine, two homes.** `packages/engine` is plain TypeScript with no browser dependencies. In the browser it runs inside an `AudioWorklet`. On the server the same code renders the live stream, so a scene sounds the same in both places.
- **The director.** `packages/scene` defines scenes, validation and presets, and the director that turns a scene and a seed into a timeline of intensity, wind and strikes. The browser can compute it locally or fetch shared chunks from the server (`POST /api/director/timeline`).
- **Streaming.** A saved scene can be played as `GET /stream/<id>`. Listeners of the same scene share one render, so a few extra listeners cost almost nothing.
- **LLM scenes.** A prompt goes to `/api/nl`, which asks a model to produce a scene, validates it against the same schema the sliders use, and returns it. Keys stay server-side or in a sealed cookie; custom endpoints go through an SSRF guard.
- **Lightweight on purpose.** One container, one SQLite file, no external services required.

The full design, including the DSP models, is in [docs/design.md](docs/design.md). Server limits are in [docs/security.md](docs/security.md).

## Quick start

You need [Bun](https://bun.sh) 1.4.2.

```sh
git clone https://github.com/madpin/hold-please.git
cd hold-please
bun install --frozen-lockfile
bun run dev
```

Open http://localhost:5173 and press play. The Vite dev page proxies to the server on port 3000.

Render a preset to a WAV file without a browser:

```sh
bun run render drizzle-leaves --sec 20 --out rain.wav
```

## Self-hosting

### Docker

```sh
docker build -t hold-please:test .
docker run --rm -p 3000:3000 -v hp-data:/data \
  -e PUBLIC_URL=http://localhost:3000 \
  -e SECRET="$(openssl rand -base64 32)" hold-please:test
```

`PUBLIC_URL` must be the URL people reach the app on. `SECRET` seals the LLM session cookie and signs Alexa stream URLs, so keep the same value across restarts. The container runs as UID and GID 1000; a new named volume inherits the right ownership. For an existing root-owned volume, fix it once:

```sh
docker run --rm --user 0:0 -v hp-data:/data --entrypoint chown \
  hold-please:test -R 1000:1000 /data
```

### Dokploy

1. New application, provider GitHub, this repository, the default branch. Enable auto deploy.
2. Build type **Dockerfile** with path `Dockerfile` and context `.`.
3. Environment: `PUBLIC_URL=https://your.domain` and a persistent `SECRET`.
4. Mount a persistent volume at `/data` (SQLite lives there).
5. Add your domain with HTTPS. Behind Traefik alone keep `TRUST_PROXY_HOPS=1`; with Cloudflare in front of Traefik use `2`.

Health check: `GET /healthz` returns `{"ok":true,"version":"…","db":true,…}`.

### Configuration

| Variable                  | Default                                                                                          | Purpose                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `PORT`                    | `3000`                                                                                           | HTTP port                                                                                   |
| `PUBLIC_URL`              | Local server URL in development                                                                  | Public HTTP(S) base URL, required in production                                             |
| `DATA_DIR`                | `/data` (`.data/` with the dev command)                                                          | Writable data directory                                                                     |
| `TRUST_PROXY_HOPS`        | `1`                                                                                              | Trusted proxies in front of the app (`2` for Cloudflare + Traefik). `0` uses the socket     |
| `SECRET`                  | Generated in development                                                                         | Base64-encoded 32-byte key, required in production                                          |
| `NODE_ENV`                | `development`                                                                                    | Set to `production` in the container                                                        |
| `OPENROUTER_API_KEY`      | Unset                                                                                            | Optional server fallback key                                                                |
| `LLM_FALLBACK_DAILY`      | `40`                                                                                             | Shared OpenRouter upstream requests per UTC day, including retries                          |
| `LLM_MODELS`              | `nvidia/nemotron-3.5-super-vl:free,z-ai/glm-5.3:free,google/gemma-4-31b-it:free,openrouter/free` | Ordered, comma-separated model names                                                        |
| `ALLOW_PRIVATE_LLM_HOSTS` | `0`                                                                                              | Set to 1 to allow private custom LLM hosts and addresses in trusted setups                  |
| `MAX_RENDERS`             | `2`                                                                                              | Concurrent stream broadcasts. Set to 0 to disable streaming                                 |
| `MAX_RENDER_UNITS`        | `MAX_RENDERS`                                                                                    | Weighted render ceiling (rain 1, fire 1.0). 12 is recommended at 1 CPU and 256 MiB          |
| `FIRE_ENABLED`            | `0`                                                                                              | Set to `1` to enable the fireplace scene (scene v2, fire presets, `/api/config` reports it) |
| `MAX_LISTENERS`           | `50`                                                                                             | Concurrent listeners per broadcast                                                          |
| `STREAM_OPUS`             | `1`                                                                                              | Enables the Ogg Opus stream. Set to 0 to return 406 for `?f=opus`                           |
| `ALEXA_ENABLED`           | `0`                                                                                              | Set to `1` to enable the Alexa custom-skill endpoint                                        |
| `ALEXA_SKILL_ID`          | Unset                                                                                            | Required when enabled, begins with `amzn1.ask.skill.`                                       |
| `TIMELINE_CACHE_ENTRIES`  | `256`                                                                                            | Maximum director chunks in the shared LRU. Zero disables caching                            |
| `TIMELINE_CACHE_BYTES`    | `5242880`                                                                                        | Total serialized bytes allowed in the director LRU. Zero disables caching                   |

The LLM session cookie is `Secure` when `PUBLIC_URL` is HTTPS. Without any proxy set `TRUST_PROXY_HOPS=0`, otherwise clients can spoof `X-Forwarded-For` and evade rate limits.

## API and streams

All mutating `/api` requests need the header `X-HP: 1` and a same-origin `Origin`.

| Route                         | What it does                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `GET /healthz`                | Liveness, version, database status and the current render and listener counts |
| `GET /api/presets`            | The built-in presets                                                          |
| `POST /api/scenes`            | Save a scene and get its short id                                             |
| `GET /api/scenes/:id`         | Read a saved scene (with `ETag`)                                              |
| `GET /s/:id`                  | Share link: opens the player with that scene                                  |
| `POST /api/director/timeline` | Director timeline chunk for `{dv, slice, fromSec, durSec}`, cached and shared |
| `POST /api/nl`                | Turn a text prompt into a scene with the connected LLM                        |
| `/api/llm/*`                  | Connect, check and disconnect an OpenRouter or OpenAI-compatible endpoint     |
| `GET /stream/:id`             | Live MP3 stream of a saved scene. Add `?f=opus` for Ogg Opus                  |
| `POST /alexa`                 | Alexa custom-skill endpoint (off unless `ALEXA_ENABLED=1`)                    |

Listen to a saved scene from any player:

```sh
mpv https://hold-please.madpin.dev/stream/<scene-id>
```

Rate limits and stream admission are listed in [docs/security.md](docs/security.md).

## Alexa

Ask an Echo for a preset, or say "imagine rain on a quiet city street". Setup, the skill model and device testing are in [alexa/README.md](alexa/README.md).

## Development

```sh
bun install --frozen-lockfile
bun run dev          # Vite on :5173 and the server on :3000
bun run lint
bun run typecheck
bun test
bun run build
bun run bench        # render throughput
```

The repository is a Bun workspace:

| Path              | What lives there                                                                     |
| ----------------- | ------------------------------------------------------------------------------------ |
| `packages/engine` | The DSP engine: drops, surfaces, thunder, wind, reverb, WAV writer                   |
| `packages/scene`  | Scene schema, parameters, presets, hashing and the director                          |
| `apps/web`        | The React and WebGL player, built with Vite                                          |
| `apps/server`     | The Hono server: API, streaming, LLM connection, Alexa                               |
| `tools`           | `render` (scene to WAV), `bench` (render throughput), load test and analysis scripts |
| `alexa`           | The Alexa skill model and setup notes                                                |

CI runs lint, typecheck, test and a Docker build with a smoke test on every pull request. Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE). MP3 output is encoded with LAME (LGPL) through `wasm-media-encoders`, and Opus with libopus (BSD-3-Clause); both are linked as npm dependencies, not copied into this repository. Notices for everything bundled are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The app ships no fonts, images or audio samples: its art is SVG and GLSL written in this repository.
