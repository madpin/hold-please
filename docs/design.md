# hold-please: Technical Design

| | |
|---|---|
| Author | Thiago Madeira Pinto |
| Reviewers | Thiago Madeira Pinto |
| Status | Draft for review |
| Last updated | 2026-12-17 |
| Repo | https://github.com/madpin/hold-please (private, created 2026-12-17). Dokploy builds from its `Dockerfile`. Local checkout: `/Users/tpinto/madpin/hold-please` |
| Domain | https://hold-please.madpin.dev (HTTPS through Dokploy and Traefik) |
| Published | No. Vault note only. |

Unconfirmed facts and measurements still to be made are marked `TODO` with an id (T1, T2, ...) and are listed in section 16.3. Decisions that need the owner are in section 16.2.

## 1. Summary

hold-please is a configurable background-noise generator. The first release is a rain machine: the user sets distance, intensity, surfaces, thunder, wind, place and storm evolution, and the sound is synthesized live. There are no audio samples anywhere. Everything is noise, filters and small physical models of drops, plates and bubbles.

The shape of the system:

- A shared TypeScript DSP engine (`packages/engine`) runs in the browser inside an AudioWorklet and on the server in Bun. Browsers always synthesize locally, so server cost does not grow with the number of browser listeners.
- The server (Bun + Hono + SQLite, one container) is the "intelligence": it saves and shares scenes, generates storm timelines, turns natural-language prompts into scenes through free OpenRouter models (with the user's own OpenRouter key, or an optional server fallback key), and renders live audio streams for places that cannot run the engine (Alexa, a "listen via URL" link, iOS lock-screen playback). Every client can get an MP3 stream; browsers that can play Ogg Opus can get a smaller Opus stream.
- Streams are the one place where server cost grows with usage. Each distinct live scene costs a render plus an MP3 encode (and an Opus encode while someone listens to the Opus stream), so the number of concurrent broadcasts is capped (default 2, section 8.3) and the cap applies to lock-screen background play, which uses the stream path.
- The UI is one immersive full-screen scene: WebGL rain on glass over a blurred procedural backdrop, lightning that flashes before the thunder arrives, and a floating glass control panel.
- Deployment is a single Dockerfile built by Dokploy, one named volume for the SQLite file, no other services.

![hp-context](images/hp-context.svg)
*Figure 1. Context*

> [!note]- Mermaid source for hp-context ([SVG](images/hp-context.svg))
> ```text
> flowchart LR
>   user(["Listener<br/>phone / laptop"])
>   voice(["Voice app user<br/>Alexa, later Google"])
>   subgraph hp["hold-please, one container on Dokploy"]
>     web["Static web app<br/>React + WebGL + AudioWorklet"]
>     api["Hono API<br/>scenes, director, NL, stream"]
>     db[("SQLite<br/>saved scenes")]
>   end
>   or["OpenRouter, free models by default<br/>or any OpenAI-compatible endpoint"]
>   alexa["Alexa cloud<br/>AudioPlayer"]
>   user -->|"HTTPS: hold-please.madpin.dev<br/>app + API"| web
>   user -->|"synthesizes audio locally"| user
>   web -->|"fetch"| api
>   api --> db
>   api -->|"scene prompt, user's own key"| or
>   voice --> alexa
>   alexa -->|"GET /stream/:id.mp3"| api
>   user -.->|"optional: listen via URL<br/>MP3, or Ogg Opus if the browser plays it"| api
> ```


### Decisions and rationale

Decisions that shape the rest of the document. Each was weighed against the alternative in the right-hand column.

| # | Decision | Rationale |
|---|---|---|
| 1 | Server and browser produce the same event schedule and the same random decisions for a seed. Sample values match to float tolerance. | The engine avoids `Math.sin/exp/log/pow` in hot paths and in scheduling and uses its own approximations built from `+ − × ÷ sqrt`, which are exact in both engines. Bit-exact output is the goal, but the tests only require equal events (1-sample tolerance) and band energy within ±0.5 dB (3.2, 13). |
| 2 | The director is a pure function in `packages/scene`. The browser can run it locally; the server exposes it at one endpoint and runs it in process for streams. | The same output from both sides means a switch between Remote and Local sources never changes the sound. The server endpoint is also the place where a non-local director (real weather, LLM-written arcs) can plug in later (7.3). |
| 3 | The director emits candidate events at the maximum rate and the engine thins them against the live sliders. | Slider moves then never refetch or reshuffle the timeline (7.1). |
| 4 | Volume, sleep timer and fade are client preferences, not scene fields. | They would otherwise change the scene hash and every share link (4.1, 10.2). |
| 5 | The LLM key lives in an `HttpOnly` cookie sealed by the server, and every LLM call is proxied by the server. | OpenRouter's OAuth guide says not to keep the key in `localStorage`, `sessionStorage`, IndexedDB or JavaScript-readable cookies. A sealed cookie also means the server stores no keys and there are no accounts (9.2). A browser-direct mode is not part of the POC. |
| 6 | The stream is one live broadcast shared by every listener of a scene. MP3 (128 kbps CBR) is the stream every client gets; Ogg Opus (VBR about 80 kbps) is an optional second format for browsers that can play it. Pre-rendered episode files are a documented fallback for Alexa and are not built. | MP3 is the one codec that Alexa, Cast, every iOS version and all browsers accept. Opus saves 37–50 % of the bandwidth where it plays, and is encoded only while it has listeners, so it costs nothing otherwise (8.4). Whether Alexa accepts an endless chunked MP3 is unverified (8.6). |
| 7 | Saved scenes are immutable and content-addressed. | Links never change, cache headers are simple, and there are no update conflicts (6). |

## 2. Goals and non-goals

Goals

- Fully procedural rain with at least 9 surfaces, thunder with physically derived delay, wind, and 5 listener environments with 6 reverb spaces, all configurable, about 40 parameters.
- The same engine in browser and server, one scene schema, one source of truth for parameter ranges.
- Cheap and light to run: one container, idle RAM well under 128 MB, no per-listener server work for browser playback.
- A stated cost for the server-rendered path: each distinct live scene is one render plus one MP3 encode, about 5 % of one core measured on production. The optional Opus encoder used another 1.94 % of one core in a local Alpine benchmark (5.5). The default cap is 2 concurrent broadcasts (`MAX_RENDERS`), any number of listeners per broadcast up to `MAX_LISTENERS`. Lock-screen background play (10.2) uses this path, so at the cap a third distinct scene gets "busy, try again" and stays on local playback.
- A UI that makes people stop and look: GPU rain on glass, synchronized lightning, fluid glass panel.
- Shareable scenes by short link, no accounts.
- Natural-language scenes through free OpenRouter models by default (9.5): with the user's own OpenRouter key, or with an optional server fallback key, or through a custom OpenAI-compatible endpoint. The feature is off when none of these is configured.
- Groundwork for voice assistants: a stable HTTPS MP3 stream URL per scene, for example `https://hold-please.madpin.dev/stream/k3F9xQ2m.mp3`.

Non-goals (POC)

- Accounts, sync across devices, payments.
- Sample playback, recorded field audio, ML audio models.
- Other sound families (ocean, fire, cafe). The engine is built so layers are modules, but only rain, thunder and wind ship.
- Native mobile apps, an actual Alexa skill or Google integration (the stream URL and a short design note in 8.6 and 8.7 keep the door open).
- A browser-direct LLM mode.
- Multi-instance horizontal scale. One container is enough; section 12 explains what breaks first.

## 3. Architecture

### 3.1 Monorepo and boundaries

Bun workspaces, four packages.

![hp-packages](images/hp-packages.svg)
*Figure 2. Workspace packages and allowed imports (solid: runtime import, dashed: type-only import)*

> [!note]- Mermaid source for hp-packages ([SVG](images/hp-packages.svg))
> ```text
> flowchart TB
>   subgraph pk["packages (pure TypeScript, no DOM, no Node APIs)"]
>     engine["engine<br/>DSP, PRNG, voices, Engine class"]
>     scene["scene<br/>zod schema, PARAMS table,<br/>presets, director, prompt builder"]
>   end
>   subgraph ap["apps"]
>     web["web<br/>Vite + React, worklet host, WebGL"]
>     server["server<br/>Bun + Hono, SQLite,<br/>MP3 and Opus streams"]
>   end
>   engine -.->|type-only| scene
>   web --> scene
>   web --> engine
>   server --> scene
>   server --> engine
>   note1["engine imports only the Scene types<br/>(import type), never zod or the director"]
>   engine -.- note1
> ```


| Package | Contents | Boundary, and why it exists |
|---|---|---|
| `packages/engine` | PRNG, deterministic math, noise sources, biquads, voices, reverb, strike resolution and thinning, `Engine` class, WAV writer for tests | Pure TS, no DOM, no Node/Bun APIs. It must load inside `AudioWorkletGlobalScope`, which has no `fetch`, no `window`, and a tight bundle budget. It uses `import type` only from `packages/scene` (the `Scene` and `TimelineChunk` types), so zod never enters the worklet bundle; a lint rule rejects any other import from `scene`. It is also the unit that gets benchmarked and snapshot-tested on its own. |
| `packages/scene` | zod schema, `PARAMS` table (range, default, unit, label, group, engine status), presets, `clampScene`, canonical JSON + hash, **director**, LLM prompt builder | The contract between UI, server and engine. Anything that needs the parameter ranges (slider, clamp, LLM prompt, docs) reads `PARAMS`. The director lives here because server and browser must run the exact same code. It has no runtime dependency on the engine. |
| `apps/web` | Vite + React app, worklet host, WebGL renderer, UI | Browser only. Imports `engine` (for the worklet bundle and the shared strike helpers) and `scene`. |
| `apps/server` | Hono routes, SQLite, broadcast registry, MP3 and Opus encoders, Ogg muxer, LLM proxy | Bun only. Imports `engine` and `scene`. Never imported by the others, so server-only code (bun:sqlite, node:crypto) cannot leak into the browser bundle. |

Single-source rule: a parameter exists in `PARAMS` once. Zod schema, TypeScript type, default scene, UI controls, LLM JSON schema and range clamping are all derived from it.

### 3.2 Determinism contract

- All randomness goes through `Rng` (xoshiro128**, seeded with `splitmix32`). Every voice gets a sub-seed `hash(seed, layerId, voiceIndex)`, so adding a layer or voice does not reshuffle the others. Uniform floats are `(x >>> 8) / 2^24`, which is exact.
- `+ − × ÷` and `sqrt` are correctly rounded by IEEE 754 and give the same result in JavaScriptCore (Bun) and V8 (Chrome). `Math.sin`, `cos`, `exp`, `log`, `pow` and `tanh` are implementation-approximated and may differ in the last bits. The engine and the director never call them in hot paths, in event scheduling or in the strike generator. `dsp/math.ts` provides `exp2`, `log2`, `pow`, `sin`, `cos` and `tanh` as polynomial approximations (tables are built at start-up with the same approximations). A lint rule bans the `Math` versions in `packages/engine` and in the director. UI code and tests may use them.
- Exponential waiting times use `-mean · ln(u)` with the engine's own `log2`. This is expected to match across engines, but the design does not depend on it: an event may land one sample off.
- What the tests promise: identical event schedules across Bun and Chrome with a 1-sample tolerance on event times, and equal 1/3-octave band energy within ±0.5 dB for a rendered scene. Bit-exact hashes are golden on one runtime only (Bun, same architecture).
- The director is stateless: every output is a pure function of `(slice, seed, t, DIRECTOR_VERSION)`. No chunk depends on another. Output is quantized (times to 1 ms, curve values to 0.001, random variates to 0.0001), so a chunk computed in the browser and one computed on the server are equal after JSON round trip. See 7.2.

## 4. Scene model and parameters

### 4.1 Scene JSON

```ts
type Scene = {
  v: 1;                       // schema version
  name: string;               // <= 60 chars, plain text
  seed: number;               // uint32
  rain:      { intensity; distance; dropSize; variability; width; closeness };
  surfaces:  { water; plants; asphalt; window; metal; canvas; umbrella; wood; gutter };
  thunder:   { rate; distance; spread; power; roll; delayMode: "realistic"|"compressed" };
  wind:      { speed; gustiness; direction; howl; rustle };
  env:       { listener: "open"|"porch"|"indoors"|"car"|"tent";
               space: "auto"|"field"|"street"|"forest"|"room"|"car"|"none";
               temperature; reverb };
  director:  { evolution: "static"|"building"|"passing"|"random"; arcMin; loop; windCoupling };
  master:    { tone };
  visual:    { timeOfDay; flash; glass; blur };      // ignored by the engine, read by WebGL
};
```

All fields are optional on input and filled from defaults. Numbers outside the range are clamped, not rejected, so a partial or sloppy LLM answer still yields a valid scene. Unknown keys are stripped. A scene is at most 8 KB canonical JSON.

Output volume, the sleep timer and its fade are not part of the scene. They are client preferences (10.2), so they never change the scene hash or a share link. A stream subscriber can pass `sleepMin` as a stream option (8.3).

### 4.2 Parameter table

`rain.distance` uses a 0..1 slider with a log mapping, `thunder.distance` is real kilometres on a log slider. The speed of sound is `c = 331.3 + 0.606·T` m/s everywhere in this document, with `T = env.temperature` (340.4 m/s at the default 15 °C).

| Path | Range | Default | Unit | What it drives |
|---|---|---|---|---|
| `rain.intensity` | 0–1 | 0.5 | – | Base rain rate `R = 0.2·250^i` mm/h (0.2 drizzle to 50 downpour; the default is 3.2 mm/h). The live value is `i = clamp(intensity · m(t) · (1 + 0.4·variability·wobble(t)), 0, 1)` with `m` and `wobble` from the timeline (7.2). Drives bed level, patter density, close-drop rate, drop size distribution (Marshall–Palmer Λ) and visual drop density. |
| `rain.distance` | 0–1 | 0.25 | – | Meters `d = 2·400^x` (2 m to 800 m). Bed level, reverb send, share of close drops `(1−x)²`. Beyond 100 m: air-absorption tilt, far trim, drift and roughness (5.3.1). |
| `rain.dropSize` | 0.5–2 | 1.0 | × | Scales mean drop diameter (Λ_eff = Λ/dropSize). 2.0 is canopy drip: fewer, bigger, lower. |
| `rain.variability` | 0–1 | 0.35 | – | Depth of the slow intensity wobble. The director supplies a unit-depth `wobble` curve in [−1, 1] (period 5–40 s); the engine scales it by `0.4·variability` (±40 % at 1). The director never reads this value. |
| `rain.width` | 0–1 | 0.7 | – | Side gain of bed and patter (mid/side), pan spread of close drops. |
| `rain.closeness` | 0–1 | 0.5 | – | Split of rain energy between diffuse patter and discrete audible drops. 1 is "drippy". |
| `surfaces.water` | 0–1 | 0.3 | weight | Water voices: bubble + splash (5.3.3). |
| `surfaces.plants` | 0–1 | 0.4 | weight | Leaf voices + secondary drips; also scales wind rustle. |
| `surfaces.asphalt` | 0–1 | 0.2 | weight | Click + film splash; wetness state. |
| `surfaces.window` | 0–1 | 0 | weight | Pane modal bank + rivulet noise. 0 in `open`; `indoors` and `car` apply a floor (5.4). |
| `surfaces.metal` | 0–1 | 0 | weight | Tin roof modal bank (dense modes, long ring). |
| `surfaces.canvas` | 0–1 | 0 | weight | Tent canvas: low membrane modes + hiss. `tent` applies a floor. |
| `surfaces.umbrella` | 0–1 | 0 | weight | Taut-fabric drum modes. |
| `surfaces.wood` | 0–1 | 0 | weight | Deck: short thuds + knock. `porch` applies a floor. |
| `surfaces.gutter` | 0–1 | 0 | weight | Downpipe drips through a delay-line resonator. `porch` applies a floor. |
| `thunder.rate` | 0–60 | 1.0 | strikes/min | Mean flash rate at the reference storm intensity `i = 0.6`. The actual rate is `min(60, rate · g(i))` (7.2): it follows `g(i)` and is capped at 60 strikes/min, so the Thunder tab shows the effective rate for the current intensity. The panel slider is a power curve, `rate = 60·p²` for slider position `p` in 0–1, with steps of 0.1 below 2, 0.5 below 12 and 1 above, so low rates keep fine control. 0 = off. |
| `thunder.distance` | 0.1–40 | 3 | km | Median strike distance (times the timeline's distance profile). Sets crack/rumble balance, lowpass and the flash-to-thunder delay. |
| `thunder.spread` | 0–3.2 | 0.5 | – | Log-normal σ of per-strike distance, `σ = 0.25 + 0.5·spread` (0.25 to 1.85). 90 % of strikes (5th to 95th percentile) land between `distance / k` and `distance · k` with `k = exp(1.645·σ)`: spread 0 is a band of ×2.3 around the median, 1.6 spans about 0.5 to 17 km around 3 km, 3.2 reaches 0.14 to 40 km. The panel edits it together with `thunder.distance` through the strike distance range slider (10). |
| `thunder.power` | 0–1 | 0.6 | – | Strike level (applied once, in the engine, 5.3.4), low-frequency weight and channel length. |
| `thunder.roll` | 0–1 | 0.5 | – | Rumble duration and echo: scales the channel length and the thunder reverb send. |
| `thunder.delayMode` | enum | `realistic` | – | `realistic`: sound arrives `d/c` after the flash. `compressed`: the flash-to-first-sound delay is `d/(4c)` so a 6 km strike arrives after 4.4 s instead of 17.6 s. Rumble spacing is unchanged. |
| `wind.speed` | 0–1 | 0.2 | – | Wind noise level and bandpass center (120 → 820 Hz). |
| `wind.gustiness` | 0–1 | 0.4 | – | Depth and frequency of gusts. The director supplies unit-depth gust curves and gust candidates; the engine scales and thins them by this value. |
| `wind.direction` | −1–1 | 0 | – | Stereo skew of rain bed and drops; slant of running drops on glass. |
| `wind.howl` | 0–1 | 0.1 | – | Level of two narrow resonances (Q≈8) in the wind. |
| `wind.rustle` | 0–1 | 0.3 | – | Leaf rustle, effective = `rustle·(0.3+0.7·plants)`. |
| `env.listener` | enum | `open` | – | Transmission filter, loss, surface floors and boosts, thunder filtering (table in 5.4). |
| `env.space` | enum | `auto` | – | Reverb preset. `auto` follows the listener. |
| `env.temperature` | −10–40 | 15 | °C | Speed of sound `c` for thunder delay and the gutter resonator. |
| `env.reverb` | 0–1 | 0.5 | – | Wet scale. |
| `director.evolution` | enum | `random` | – | `static`, `building`, `passing`, `random` (7.2). |
| `director.arcMin` | 5–180 | 20 | min | Length of one storm arc. |
| `director.loop` | bool | true | – | `passing` only: repeat the cell with a fixed gap. Ignored by the other modes. |
| `director.windCoupling` | 0–1 | 0.5 | – | How strongly wind follows storm intensity. Applied by the engine as `wind mult = 1 + windCoupling·(m − 1)`. |
| `master.tone` | −1–1 | 0 | – | Tilt EQ: −1 warm (+4 dB @150 Hz, −5 dB @6 kHz), +1 bright. |
| `seed` | uint32 | random | – | Whole-scene randomness. |
| `visual.timeOfDay` | 0–24 | 22 | h | Backdrop palette. |
| `visual.flash` | 0–1 | 0.8 | – | Lightning brightness (capped by reduced-motion). |
| `visual.glass` | 0–1 | 0.7 | – | Amount of drops and trails on the glass. |
| `visual.blur` | 0–1 | 0.6 | – | Backdrop defocus (mip level bias). |

`closeness`, `delayMode`, `env.reverb` and `visual.*` extend the original list ("any other setting possible").

### 4.3 Presets (in code, versioned with the schema)

Presets are plain `Scene` objects in `packages/scene/presets/`. They ship in the bundle and `GET /api/presets` returns them for clients that want a list without the JS (voice apps). Presets with thunder use strikes at 1.5–3 km so the flash-to-thunder delay (4–9 s) is easy to feel; the one distant preset uses `compressed` delay.

| Id | Intent | Key settings |
|---|---|---|
| `drizzle-leaves` | Light, close, calm | intensity .2, plants .8, water .2, no thunder, wind .1 |
| `tin-roof-night` | Steady roof patter | intensity .55, metal .9, gutter .3, thunder 3 km at .5/min |
| `window-storm` | Classic | env `indoors`, window .9, intensity .65, thunder 2 km at 1.5/min, building |
| `distant-thunderstorm` | Rain far away, rolling thunder | rain.distance .8, thunder 8 km, `compressed` delay, roll .9, passing |
| `tent-downpour` | Heavy | env `tent`, canvas .9, intensity .9, wind .5 |
| `car-rain` | Isolation | env `car`, window .6, intensity .5, low wind |
| `forest-after-rain` | Drips | intensity .15, dropSize 1.8, plants 1, water .4, closeness .9 |
| `city-street-night` | Urban | asphalt .8, water .3, space `street`, distance .4 |
| `porch-summer-storm` | Stormy | env `porch`, wood .5, plants .4, thunder 1.5 km, building |

## 5. DSP engine

### 5.1 Engine API

```ts
export interface EngineOptions { sampleRate: number; seed: number; quality?: 0 | 1 | 2 }  // 2 = full
export class Engine {
  constructor(opts: EngineOptions);
  setScene(scene: Scene, rampSec?: number): void;        // full replace; default ramp 0.5 s
  setParams(patch: DeepPartial<Scene>, rampSec?: number): void;
  pushTimeline(chunk: TimelineChunk): void;              // chunks may overlap; identical versions agree, later wins
  dropTimelineAfter(tSec: number): void;                 // after a director-input edit
  setQuietWindows(w: [number, number][]): void;          // strikes whose sound would overlap a window are rejected
  render(left: Float32Array, right: Float32Array, frames: number): void;  // any frames; internal 128-frame blocks
  drainEvents(out: EngineEvent[]): number;               // lightning, glassHit, gust, for visuals
  readonly timeSec: number;                              // frames rendered / sampleRate
}
export function effectiveThunderRate(scene: Scene, m: number): number;    // strikes/min shown in the UI
```

Rules: no allocation in `render`, no `Math.random`, no `Date`. All voice pools, delay lines and filter state are allocated in the constructor. Parameters are smoothed with a one-pole per block (time constant 80 ms; 300 ms for filter cutoffs) so a slider drag never zippers. Control rate is once per 128-frame block, which is 2.7 ms at 48 kHz. When a pushed chunk replaces curves ahead of the playhead, the engine cross-fades the curve values over 2 s so a director-input edit has no step.

Quiet windows use half-open scene-clock intervals. A strike is rejected if its first sound through the end of its estimated rumble overlaps any window. First sound is the flash frame plus the delay rounded to the nearest frame. The interval ends after `ceil((plan.duration + 3) · sampleRate)` more frames, including the voice tail. Touching endpoints are allowed.

The engine owns thinning: for each timeline candidate it decides at the candidate's time, from the live sliders, whether the event happens and what it looks like (5.3.4, 7.1). `quietWindows` is used only by episode rendering (8.5), which is not in the POC.

### 5.2 Signal graph

![hp-dsp-graph](images/hp-dsp-graph.svg)
*Figure 3. DSP signal graph*

> [!note]- Mermaid source for hp-dsp-graph ([SVG](images/hp-dsp-graph.svg))
> ```text
> flowchart LR
>   subgraph src["Sources, per block of 128 frames"]
>     bed["Rain bed<br/>pink + brown noise"]
>     pat["Patter<br/>shot-noise grains"]
>     drops["Close drops<br/>voice pool per surface"]
>     modal["Modal banks<br/>glass, metal, canvas,<br/>umbrella, wood"]
>     gut["Gutter<br/>delay-line resonator"]
>     thun["Thunder voices<br/>crack + rumble"]
>     wind["Wind<br/>bandpassed noise<br/>+ howl + rustle"]
>   end
>   subgraph ctl["Control, per block"]
>     scn["Scene params"]
>     tl["Timeline: curves + events"]
>     mix["ControlState<br/>smoothed, environment mapping,<br/>thunder thinning, quiet windows"]
>   end
>   rainbus["Rain bus"]
>   windbus["Wind bus"]
>   thbus["Thunder bus"]
>   env["Environment filter<br/>transmission LP + loss"]
>   rev["FDN reverb<br/>8 lines"]
>   mst["Master<br/>tone tilt, soft limiter"]
>   out(["stereo out"])
>   scn --> mix
>   tl --> mix
>   mix -. gains, cutoffs, rates .-> src
>   bed --> rainbus
>   pat --> rainbus
>   drops --> rainbus
>   modal --> rainbus
>   gut --> rainbus
>   wind --> windbus
>   thun --> thbus
>   wind -. skew, gusts .-> rainbus
>   rainbus --> env
>   windbus --> env
>   thbus --> env
>   env --> mst
>   env -- "send per bus" --> rev
>   rev --> mst
>   mst --> out
>   out -.-> cg["client only: volume and sleep fade<br/>(GainNode after the worklet)"]
> ```


Every source produces mono or stereo into a bus. Buses go through the environment filter, a send to one shared FDN reverb, and the master chain (tone tilt and soft limiter). Thunder gets its own bus because the environment treats it differently (a window transmits thunder's low end and blocks the crack). Output volume and the sleep fade are applied by the client after the worklet (10.2); the server stream is unity gain.

### 5.3 Layer models

Common building blocks: `Rng`; `Pink` (Paul Kellet 3-pole), `Brown` (leaky integrator, `y += 0.02·(w − y)`), RBJ `Biquad` (TDF-II), `ShotNoise` (exponentially decaying impulses with Poisson arrivals), `Modal` (parallel 2-pole resonators), `Fdn8`. Every layer is normalized to unit RMS at its reference setting and multiplied by a trim from the gain-staging table (5.3.6).

#### 5.3.1 Rain bed (far field)

The sum of thousands of drops that cannot be resolved. `bed = pinkL/pinkR` plus a little brown, band-shaped to a broad hump around 1–5 kHz (high shelf −3 dB at 8 kHz, low cut 120 Hz). Below, `i` is the live intensity from 4.2 and `x` the distance slider.

```
dm      = 2 · 400^x                              // meters
gain    = (1 + 0.2·400^x)^-0.5 · level(i)        // area source: slower than 1/r
level   = 0.25 + 0.75 · i^0.7                    // reference level in 5.3.6
rev     = (0.08 + 0.5 · x) · farTrim             // send
side    = rain.width · (1 - 0.4·x)               // M/S: mid = shared noise, side = independent noise
```

Up to 100 m (`x = 0.653`) the bed is unchanged by the far field. Beyond it, distance acts through one quantity, the octaves beyond 100 m: `octavesBeyond100(x) = max(0, 8.644·(x − 0.653))`, which is 0 at 100 m and about 3 at 800 m. Call it `T`.

- **Air-absorption tilt.** The bed and the patter go through two cascaded one-poles (`AirTilt`, a smooth f² roll-off, no resonance) whose corner is `tiltCorner(T) = 1 / (0.085e-3 · T^1.45)` Hz. The 8 kHz level against 500 Hz, relative to 25 m, falls by −8.9, −18.4 and −28.3 dB at 200, 400 and 800 m (ISO 9613-1 at 20 °C and 70 % RH gives −13, −28 and −58 dB; the model deliberately stops short of that so far rain keeps some air). It replaces the old fixed bed lowpass; the user's tone and the listener transmission filter still apply after it.
- **Two-part rain cell.** The far field is a near-edge part (corner `tiltCorner(T)`) and a far part (corner half as high, so duller). Their levels drift slowly and power-complementary (the near part gains while the far part loses, as the edge of the shower moves toward or away from the listener), with first-order Gaussian processes at 0.04 and 0.35 Hz and a depth of `2.8·min(1, T/2)` dB. The spectrum moves, the loudness does not.
- **Roughness.** The two parts are multiplied by log-gain noise band-limited to 60–600 Hz (depth `0.85·min(1, T/0.5)`), which gives the envelope the heavy tail (kurtosis 3.5–3.7) of real distant rain instead of filtered static (kurtosis 3.0).
- **Frequency-dependent side coherence.** Low frequencies stay shared between the channels and a decorrelated high band opens up with distance (a 1.3 kHz high shelf on the side signal, up to +2.5 dB, and on the wet path +3.5 dB), so the inter-channel correlation at 2 kHz at 200–800 m is 0.25–0.31 and rises toward the low end. The fixed `1 − 0.4·x` side narrowing stops applying beyond the stereo ramp (`x` 0.4 to 0.75) on the rich path.
- **Wind through the same tilt.** Wind passes through the same `AirTilt` and the far trim, so it no longer is the only high-frequency content at 800 m. The leaf-rustle gate has a 3 ms attack (its instant step was a broadband click).
- **Far trim** of −1.4·T^1.2 dB, with `T` the octaves beyond 100 m of the user's own (base) distance. It scales bed, wind and reverb send, so the level falls monotonically from 100 m to 800 m (−22.7 to −33.1 dB RMS) instead of rising again.
- **Loudness keeper.** A K-like weighted power follower (about 100 ms) compares the output with the undrifted mix and trims the gain (0.33–3×), so drift and roughness move the spectrum and texture but never the measured loudness.

The level law, the far trim and the keeper reference follow the **base** distance. The director's distance offset (7.1) only changes the tilt, the drift depth and the roughness, so a storm that moves the rain closer or farther changes its texture, not its loudness. Quality tiers 0 and 1 get the tilt and the wind filtering only; tier 2 gets the full model (two parts, drift, roughness, decorrelated side, keeper).

Intensity also raises the density of the mid-field patter, so a downpour is not just a louder hiss.

#### 5.3.2 Mid-field patter

A dense granular stream: a `ShotNoise` envelope multiplies white noise that is band-passed by two parallel biquads. Grain rate `λ_m = 200 + 2800·i^1.3` per second, grain decay `τ_g` 1–8 ms (shorter at high intensity).

- Grain amplitude: `A_g = trim_p · sqrt(2 / (λ_m · τ_g)) · (0.6 + 0.8u) / 0.9`, with `u` uniform. The `sqrt(1/(λ τ))` term keeps the patter power independent of grain density (power of a Poisson grain train is `λ·A²·τ/2`); `0.9 ≈ sqrt(E[(0.6+0.8u)²])` normalizes the jitter. The overall patter level then follows `level(i)` from the bed.
- Bands: band 1 at `fc` with Q 0.9, band 2 at `min(2.1·fc, 12 kHz)` with Q 0.9, mixed 0.6 / 0.4.
- Band center from the surface mix: `fc = Σ w_s · centroid_s / Σ w_s` over the effective weights (5.3.3), with centroids leaves 3.5 kHz, water 4.5 kHz, asphalt 6 kHz, metal 2.2 kHz, canvas 1.2 kHz, wood 0.8 kHz. If `Σ w_s < 0.02`, `fc = 3 kHz`.

Cost is one RNG and a few multiplies per sample, which is why the engine can drop to patter-only on weak devices.

#### 5.3.3 Close drops, one model per surface

Drop physics shared by all surfaces. Diameters come from the Marshall–Palmer distribution, `N(D) ∝ exp(−Λ·D)`, `Λ = 4.1·R^−0.21` mm⁻¹, truncated to 0.5–5 mm, sampled by inverse CDF. Terminal velocity `v(D) = 9.65 − 10.3·exp(−0.6·D)` m/s (source to confirm, T1). Impact amplitude `a ∝ (D³·v²)^0.5`, normalized. Close-drop arrival rate (all surfaces together):

```
λ_c = (4 + 90 · i^1.6) · closeness · (1 - distance)^2  drops/s     // max 94/s at i = 1, closeness = 1, distance = 0
```

Each drop picks a surface with probability `w_s / Σw` over the effective weights, a pan from the PRNG scaled by `rain.width` and `wind.direction`, and spawns a voice (or an excitation into a shared modal bank). If `Σw < 0.02` (every surface off) the drop uses a neutral ground voice: a lowpassed thud (500–1200 Hz, decay 15 ms) plus a short water click. The voice count is capped by quality tier (64 at tier 2, 32 at tier 1, none at tier 0).

**Effective weights.** The listener environment (5.4) may raise a floor and then multiply: `w_s' = max(w_s, floor_env(s)) · mult_env(s)`. Weights are then power-normalized: `g_s = w_s' / sqrt(max(Σ w'², 1))`. Moving one weight never makes the scene louder than the all-on case, and low totals are not boosted. The pick probability and the patter centroid use `w'`.

Voices that vary per drop (water, leaves, asphalt, gutter) are per-voice synths. Surfaces that ring with fixed modes (window, metal, canvas, umbrella, wood) use **one shared modal bank per surface, excited by an impulse stream**. This makes their cost independent of drop density: a per-drop 10-mode voice at 100 drops/s and 150 ms ring is 150 concurrent voices, while a shared bank is 10 resonators regardless of rate.

| Surface | Model | Per-drop variation | Parameters |
|---|---|---|---|
| Water | Impact: 1–2 ms bandpassed noise click (fc 2–6 kHz). Bubble (probability 0.55 for D in 0.8–1.2 mm or D > 2.2 mm, else 0.12): damped sine with rising pitch, `s(t) = a·sin(2π·f0·(1+ξ·d·t)·t)·e^(−d·t)` | Bubble radius `r = 0.25–1.4 mm`, `f0 = 3.26/r` Hz·m (Minnaert; the paper's `3/r` is the rounded form), `d = 0.043·f0 + 0.0014·f0^1.5` s⁻¹, rise `ξ = 0.1` | `f0` 2.3–13 kHz. At f0 = 4 kHz: d ≈ 526 s⁻¹, ring time constant 1.9 ms, voice life ≈ 10 ms. |
| Plants | Leaf strike: bandpassed noise burst (fc 1.5–5 kHz, Q 1–2, decay 6–20 ms) + one leaf mode (300–900 Hz, decay 30–60 ms). Canopy wetness `w` in 0–1 spawns secondary drips at rate `0.3·w` per second, delayed 50–800 ms, diameter ×1.5–2, landing on a lower leaf (max depth 2) or soil (lowpassed thud + water click) | Stiffness, fc, delay | `dropSize` large favors secondary drips. Wetness: `dw/dt = (λ_leaf/400)·(1 − w) − w/30 s`, where `λ_leaf` is the leaf-hit rate in hits/s. It saturates below 1 (≈0.13 at 2 hits/s, ≈0.6 at 20, ≈0.82 at 60). |
| Asphalt | Sharp click (0.2–0.6 ms exponentially decaying noise, high-passed 1.5 kHz) + thin-film splash (bandpassed 3–8 kHz, decay 8–25 ms). Street wetness `wet` in 0–1 rises toward `target = clamp(i/0.5, 0, 1)` with τ = 60 s and falls with τ = 300 s; click centroid moves 9 kHz → 4 kHz and splash share rises as `wet → 1` | Amplitude, splash length | `wet` starts at `0.7 · target(i)` when the engine is created or the asphalt weight first becomes non-zero, so a downpour does not begin on dry tarmac. |
| Window / glass | Shared modal bank (table below) plus rivulet layer: continuous bandpassed noise 2–6 kHz with slow random envelope | Per-drop random mode weights in two groups | `indoors` and `car` raise the floor (5.4). |
| Metal / tin roof | Shared bank, dense modes, plus a 6 ms noise burst | Mode weights | Strongly intensity-linked ring. |
| Tent canvas | Shared bank of membrane modes plus a 2–6 kHz hiss burst | Weights | Heavily damped, soft. |
| Umbrella | Shared bank of drum modes plus patter | Weights | Close, loud, low. |
| Wood deck | Shared bank: thud and knock | Pitch, decay | |
| Gutter / downpipe | Slow drips (0.5–3/s ∝ intensity) as small bubble voices (600–1500 Hz) into a feedback delay line (length 0.5–2 m, `delay = 2L/c`, feedback 0.85, lowpassed) | Drip size, L per scene | Comb-like pipe tone. |

**Modal banks.** A mode is a 2-pole resonator `y[n] = 2r·cos(ω)·y[n−1] − r²·y[n−2] + b·x[n]`. Each mode is specified by its frequency and its **decay time constant τ** (1/e amplitude), so `r = exp2(−1.4427/(τ·fs))`. Q is not a parameter; it follows as `Q = π·f·τ`. `b` is set so a unit impulse produces a peak of about 0.5 per unit mode weight. Mode frequencies are drawn once per scene from the scene seed.

| Surface | Modes | Frequency distribution | Decay τ | Excitation |
|---|---|---|---|---|
| Window | 6 | Rectangular plate: `f_mn = f11 · (m² + (n·ar)²) / (1 + ar²)` for (m,n) = (1,1), (2,1), (1,2), (2,2), (3,1), (1,3); `f11` log-uniform 400–900 Hz, `ar` uniform 1.2–2; modes above 4 kHz dropped | `clamp(0.12·(800/f)^0.8, 0.02, 0.15)` s | 0.3 ms click |
| Metal | 10 | Log-uniform 200–3500 Hz, at least 6 % apart (redraw on conflict) | `clamp(0.4·(300/f)^0.6, 0.08, 0.4)` s | click + 6 ms noise burst |
| Canvas | 4 | Log-uniform 80–400 Hz, at least 15 % apart | uniform 30–60 ms | impulse + hiss burst |
| Umbrella | 3 | Uniform 150–350 Hz | uniform 8–20 ms | impulse |
| Wood | 2 | Knock 90–180 Hz (τ 25 ms); thud mode log-uniform 200–1200 Hz | uniform 10–25 ms | impulse |

Excitation scaling: a drop that lands on the surface injects an impulse of amplitude `a_drop · g_s · jitter` into the bank. Each mode has a fixed weight `m_n` uniform in [0.3, 1], normalized so `Σ m_n² = 1`. For window and metal the modes are split into a low and a high group and each drop draws a group gain uniform in [0.4, 1]. There is no rate compensation: a bank driven by Poisson impulses has RMS ∝ `sqrt(λ_s·τ)`, which is the natural way for loudness to grow with intensity. Bank trims are calibrated at `λ_s = 20/s`.

References for the drop model: van den Doel, [Physically based models for liquid sounds](https://doi.org/10.1145/1101530.1101554) (the ICAD 2004 version with the formulas above is [here](http://repository.gatech.edu/bitstreams/d5d2bbeb-62d6-47fa-960d-8524b5a987ee/download)); Medwin et al. 1990 on impact and bubble sound of raindrops; Pumphrey and Elmore 1990 on bubble entrainment (full citations in section 17). The `d` and `ξ` formulas and `f = 3/r` match the ICAD PDF. The bubble probability table follows Pumphrey and Elmore's regimes and needs a listening pass (Q5).

#### 5.3.4 Thunder

One strike is a **line source**. The lightning channel is a tortuous polyline of 40–120 main segments plus branches, with end-to-end ground extent `L`. Every segment `k` at distance `r_k` from the listener emits a short N-wave that arrives at `t_flash + delay + (r_k − r_min)/c`, with amplitude `∝ sqrt(E_k) / r_k`. The sum of those arrivals makes the multi-peaked rumble, and its duration is physical: `(r_max − r_min)/c`.

**Delay and realism control.**

```
c         = 331.3 + 0.606 · T                      // m/s; 340.4 at 15 °C
delay     = r_min / c                              // realistic: 3 km -> 8.8 s, 6 km -> 17.6 s
delay     = r_min / (4 · c)                        // compressed: 3 km -> 2.2 s, 6 km -> 4.4 s
```

`thunder.delayMode = compressed` shortens only the flash-to-first-sound gap. Arrival spacing inside the strike, and so rumble length, stay physical. The visuals always flash at `t`.

**Resolving a strike.** The director emits a candidate (7.1) with random variates only. When the engine reaches the candidate's time it applies the live scene:

```
d_med     = thunder.distance · 1000 · tdist(t)       // m; tdist = timeline distance profile, 1 if none
sigma     = 0.25 + 0.5 · spread
distM     = fold(d_med · exp(sigma · z))              // z: normal variate from the candidate; fold keeps 100 m to 40 km
energy    = 0.3 + 0.7 · beta                          // beta: Beta(2,2) variate. No power term here.
L         = clamp(3000 · exp(0.5 · zL) · (0.6 + 0.8·power) · (0.5 + roll), 300, 12000)  // m; zL from the strike seed
level     = power · energy · (1 + distM/300)^-0.9     // the only place power scales loudness
fc(d)     = 6000 / (1 + 1.3 · d_km^1.1) + 90  Hz      // 4.5 kHz @0.3 km, 0.8 kHz @5 km, 0.3 kHz @15 km
```

`fold(x)` is the identity on 100 m to 40 km. Outside it, `log2(x/100 m)` reflects off both limits (a triangle wave of period `2·log2(400)`), so a wide spread keeps the mix of near and far strikes instead of piling the excess onto 100 m or 40 km. Everything below depends on the strike's own `distM`: first arrival `distM/c` (a quarter of that when compressed), `fc`, `level` and crack share.

`power` also adds a low-frequency shelf (+4 dB·power below 150 Hz) and lengthens the channel, but it scales level only through `level`. The `energy` field in the emitted `lightning` event is the variation term, not multiplied by `power`, and drives flash brightness.

**Channel generator** (`ThunderPlan`, built at trigger time from `Rng(strike seed)` with fixed-size arrays, no allocation):

1. *Orientation.* The channel's heading makes an angle `θ` with the line of sight (pointing away from the listener), `θ` uniform in [0, π/2], lateral sign random. Radial extent is about `L·cos θ`: a channel pointing away gives a long roll (duration up to about `L/c`, 8–13 s for a 3–4.5 km channel), one crossing the line of sight gives a short clap.
2. *Main polyline.* `n` uniform 40–120 segments, step `ℓ = 1.25·L/n` (the wander makes the path about 25 % longer than the end-to-end extent). The near end is at distance `distM`. Direction update: `dir' = normalize(0.75·dir + 0.15·u + 0.25·w)` with `u` the heading and `w` a random unit vector. This keeps persistence high (smooth bends) and a net drift along `u`.
3. *Branches.* At each main segment, with probability 0.05 (at most 6 per strike), start a branch of 3–12 segments with initial direction `normalize(dir + 0.9·w)`, step `0.7·ℓ`, the same persistence update but no pull toward `u`. Total segments are capped at 192.
4. *Energy.* `E_k = ℓ_k · (1 + 0.6·z_k) · b_k`, with `z_k` a unit-variance variate (sum of four uniforms, scaled), clamped at ≥ 0.1; `b_k = 1` on the main channel, 0.35 on branches, and the first fifth of main segments (the ground end) is ×2. Normalize `Σ E_k = 1`.
5. *Arrivals.* From segment midpoints: `r_k`, `r_min`, `r_max`, `τ_k = (r_k − r_min)/c`, relative amplitude `a_k = sqrt(E_k) · (r_min/r_k) · exp2(−(r_k − r_min)/6000)`. The reported `delay` uses `r_min`, which is within a few percent of `distM`.
6. *Duration.* `duration = (r_max − r_min)/c + 1.5 s·roll`, capped at 40 s. Voice life is `duration + 3 s`. At most 8 thunder voices sound at once. When a ninth strike starts, the quietest voice (current envelope × level; the oldest on a tie) is stolen and fades out through a 100 ms raised-cosine ramp, so stealing makes no click. Strikes that are scheduled but not yet sounding wait in a pending list of at most 64; the oldest is dropped beyond that. Above 3 active voices the thunder bus applies a polyphony trim of `√(3/active)`, smoothed by a 0.3 s one-pole, so a dense storm does not get louder in proportion to the voice count.

**Combining crack and rumble.** Both branches use the same arrivals and the same `level`:

- Crack share `χ = 0.5 · clamp(1 − d_km/3, 0, 1)`: zero at 3 km and beyond.
- *Rumble*: brown noise → lowpass at `fc(r(t))` with `r(t) = r_min + c·t`, multiplied by an envelope. The envelope is built from arrival power binned at 100 ms, `P_b = Σ a_k²` for arrivals in bin `b`, smoothed with a [¼ ½ ¼] kernel twice, scaled by `(1 − χ)`, square-rooted to amplitude, and interpolated in the log domain. After the last arrival it decays with time constant `0.6 s·roll`. Branch segments produce the secondary peaks directly, so no extra bumps are added.
- *Crack* (only when `distM < 3 km`): for each arrival with `τ_k < 1.5 s`, an N-wave `p(t) = A_k·(1 − 2t/T)` for `0 ≤ t ≤ T` with `A_k = sqrt(χ)·a_k`, and `T = clamp(0.4 ms + 0.53 ms·d_km, 0.4, 2 ms)`. A 30–80 ms noise burst with a falling spectral centroid is added at the first arrival. Crack arrivals are high-passed at 400 Hz so they do not add to the rumble band.
- Pan: `bearing` from the event, narrowed with distance (`pan·(1 − 0.5·d_km/20)`).

Cost is about 20–30 ops per sample per active voice, only while active. At 8 voices the worst block measured on Apple Silicon is 0.09–0.16 ms for tiers 0, 1 and 2 against the 2.67 ms budget (5.5).

The **rate** is not an engine feature of the strike model. The director emits `lightning` candidates (7.1); the engine thins them and schedules the sound at `t + delay`, and the visuals flash at `t` (10.4). The engine emits a `lightning` `EngineEvent` with the resolved `distM`, `energy`, `bearing`, `strokes` and flash seed at time `t` for the UI.

#### 5.3.5 Wind

`pink → bandpass (fc = 120 + 700·u, Q = 0.7 + 1.3·u) → lowpass 1.5 kHz`, where `u = wind.speed · windMult · (0.4 + 0.6·gust)`, clamped to 0–1, `windMult = 1 + windCoupling·(m − 1)` and `gust` the live gust value. So Q rises from 0.7 in a breeze to 2 in a gale. Two resonances (Q≈8, 400–1200 Hz, centers slowly random-walked) add `howl`. Rustle: noise high-passed at 2 kHz, sparse-gated at a rate ∝ `u²`, scaled by `rustle`. Wind affects rain: bed pan offset `0.3·direction·u`, patter grain rate × `(1 + 0.35·gust)`, and the visual slant of running drops.

Gust value: `gust(t) = clamp(0.5·gustCurve(t)·gustiness + Σ accepted gust events, 0, 1)`. Gust candidates are accepted when `u_c < clamp(0.6·gustiness·m, 0, 1)` (7.1).

#### 5.3.6 Gain staging

Reference levels for the default scene with `env.listener = open`, measured at the master input before the limiter. These are starting values; the listening pass after J3a (Q5) adjusts them, and the loudness test in section 13 enforces the sum.

| Layer | Reference RMS (dBFS) | Peak guide (dBFS) | Set by |
|---|---|---|---|
| Rain bed | −27 | −15 | `level(i)`, distance gain, bed trim |
| Patter | −29 | −16 | grain amplitude law, patter trim |
| Close drops (busy scene, all surfaces) | −31 | −10 | drop amplitude `a`, voice trim 0.35 |
| Modal bank (one surface at weight 1, λ_s = 20/s) | −30 | −12 | bank trim, per surface |
| Gutter | −38 | −20 | gutter trim |
| Wind (speed 0.2, gust 0.5) | −34 | −18 | `u`, wind trim |
| Thunder rumble (while active, `power·energy = 1`, d = 3 km) | −22 | −8 | `level`, thunder trim |
| Thunder crack (d < 3 km) | – | −6 | `level`, crack share |
| Reverb return | −36 | – | send levels, `env.reverb` |
| Master | – | ≤ −0.5 | tone tilt (±4 dB), soft limiter: linear below −6 dBFS, soft knee to a −0.5 dBFS ceiling |

The default rain-only scene sums to about −23 dBFS RMS (power sum of bed, patter, drops, wind and reverb); the target is −22 ± 2 dBFS.

### 5.4 Listener environment

Each listener setting defines a transmission filter for rain, a floor and multiplier per surface (5.3.3), a thunder filter and a default space. A floor makes a surface play in a place where it must exist (an indoor window, tent canvas) even when its slider is 0.

| `env.listener` | Transmission (rain) | Surface floors and multipliers | Thunder | Default space |
|---|---|---|---|---|
| `open` | none | none | full | `field` |
| `porch` | roof shields the bed: −4 dB; close drops from roof edge | floor wood 0.2, gutter 0.2; wood ×2, gutter ×2 | full, −1 dB | `room` |
| `indoors` | lowpass 3.2 kHz + −9 dB for the bed, window layer on top | floor window 0.5; window ×1.6, metal ×1.2 (if on), others ×0.3 | lowpass 1.2 kHz, −6 dB; crack removed | `room` |
| `car` | lowpass 2.4 kHz, −10 dB, roof drum mode ~180 Hz | floor window 0.4; window ×1.0, metal ×1.5 | lowpass 0.8 kHz, −10 dB | `car` |
| `tent` | lowpass 4 kHz, −6 dB | floor canvas 0.5; canvas ×2, others ×0.2 | lowpass 2 kHz, −5 dB | `none` |

With the defaults, `indoors` plays the window layer at `max(0, 0.5)·1.6 = 0.8`.

| Space | RT60 | Damping (HF decay ratio) | Pre-delay | Notes |
|---|---|---|---|---|
| `field` | 0.4 s | high | 12 ms | Very damped, quiet tail |
| `street` | 1.2 s | medium | 35 ms | Plus a 90 ms slap echo at −18 dB |
| `forest` | 0.8 s | high | 20 ms | Smooth, leaf scatter |
| `room` | 0.6 s | medium | 8 ms | |
| `car` | 0.15 s | high | 3 ms | Small cabin |
| `none` | 0.1 s | high | 0 ms | Wet scale ×0.3; used by `tent` |

Reverb is an 8-line FDN with a Hadamard feedback matrix (fast Walsh–Hadamard, 24 add/sub per sample), per-line one-pole damping, prime delay lengths of 23–64 ms scaled by room size. A chain of four Schroeder allpasses diffuses the input first, and each line's read position drifts slowly (80 samples peak to peak, 0.1–0.5 Hz, linear interpolation), so the tail has no fixed echo period or static modes. The diffused onset is kept quiet, since a strong single copy of the send is heard as a flutter echo. Tier 1 runs 4 lines with one allpass inside each loop to keep the same density. Send per bus: rain bus `0.08 + 0.5·distance`, thunder bus `0.25 + 0.5·roll`.

### 5.5 CPU and memory budget

Estimates by counting arithmetic per output sample. They are not measurements. J1 and J3a produce a benchmark that replaces them (section 15).

| Layer | Typical ops/sample | Worst case | Notes |
|---|---|---|---|
| Bed (2 ch) | 64 | 64 | noise, pink, 2 biquads per channel |
| Patter (2 ch) | 50 | 50 | shot noise + 2 bandpass |
| Close drops | 60 (≈5 live voices × 12) | 768 (64 voices × 12) | typical: busy scene, λ_c ≈ 60/s, ~80 ms mean life with secondary drips. Worst: the tier 2 voice cap |
| Modal banks | 80 (~11 resonators) | 175 (25) | only banks with weight > 0.02 run |
| Gutter | 10 | 20 | |
| Thunder | 0 | 240 | 8 voices max |
| Wind | 55 | 55 | |
| Reverb FDN | 80 | 80 | |
| Env filter + master | 55 | 55 | |
| **Total** | **≈ 454** | **≈ 1 507** | |

**Thunder at rate 60, measured** (`bun tools/thunder-dense.ts`, Apple Silicon, Bun 1.4.2; 60 s, tier 2, strikes at 1 km, spread 1.5): peak −0.94 dBFS, mean −13.3 LUFS, short-term loudness p5–p95 1.39 LU. At rate 12 the peak is −1.18 dBFS. The worst 128-frame block with 8 forced voices costs 0.09–0.16 ms on tiers 0, 1 and 2 (budget 2.67 ms).

**Far rain, measured** (`bun tools/far-rain-bench.ts`, Apple Silicon, Bun 1.4.2): tier 2 at maximum distance costs 0.051 ms per 128-frame block, against 0.024 ms before the far-field model. Tiers 0 and 1 are unchanged. The block budget is 2.67 ms.

At 48 kHz that is 21.8 Mops/s typical and 72 Mops/s worst. A 128-frame block is 2.67 ms. With an assumed 0.3–1 Gops/s sustained for JIT-compiled scalar JS in a worklet, typical uses 2–7 % of the block budget and worst 7–24 %. Target: under 25 % of the block budget on a mid-range Android phone, checked by the J5 benchmark. Engine quality tiers if it does not hold:

| Tier | Change |
|---|---|
| 2 (full) | as above; voice cap 64 |
| 1 | voice cap 32, FDN 4 lines, no secondary drips |
| 0 | patter-only close layer (no per-drop voices), reverb off, mono thunder |

**MP3 encoder comparison.** Measured on an Apple M-series laptop with Bun 1.4.2, 120 s of stereo 44.1 kHz noise at 128 kbps CBR.

| Encoder | Time for 120 s | × real time | CPU share of one core | Notes |
|---|---|---|---|---|
| `@breezystack/lamejs` 1.2.7 (pure JS) | 4.21 s | 28× | 3.5 % | LGPL-3.0 |
| `wasm-media-encoders` 0.7.0 (LAME in WASM) | 1.41 s | 85× | 1.2 % | wrapper MIT, bundles LAME (LGPL) |
| `ffmpeg` `libmp3lame`, subprocess | 1.05 s | 114× | 0.9 % incl. process start | needs ffmpeg in the image |
| `lame` CLI, subprocess | 1.86 s | 65× | 1.5 % | Alpine `lame` 3.100 is in `main` |

**Measured on production** (Dokploy container, 256 MB and 1 CPU limit, 4-core host, `docker stats` every ~6 s, MP3 128 kbps CBR 48 kHz stereo, saved presets):

- Idle: 0.05–0.15 % of one core, 14.7 MiB RSS.
- One live broadcast (Drizzle on Leaves): 4.6–5.4 % of one core steady, 24–28 MiB. The first ~10 s run at 9–16 % while the 1 s lead burst renders.
- Two distinct broadcasts: 10–10.5 % of one core steady, 30–33 MiB.

So one distinct broadcast costs about 5 % of one core and about 8 MiB above a base of about 15 MiB. Listeners of the same broadcast cost only the MP3 fan-out. A local run of `apps/server/scripts/stream-bench.ts 120` gives 5.34 % of one core per stream. Bytes reach Cloudflare steadily at 16 KB/s (81 920 bytes per 5 s). The optional Opus encoder used 1.94 % of one core in a local Alpine encode benchmark. Its production CPU and memory increment are unmeasured.

`BASE_URL=https://hold-please.madpin.dev bun apps/server/scripts/handoff-check.ts HkUhkNGb` captured Drizzle on Leaves at four offsets, allowing the saved-seed broadcast to expire between requests. All responses decoded as MP3 with ffmpeg. The delay column is the best alignment on a 1 ms grid within the 50 ms MP3 delay allowance. It measures the decoded envelope alignment with the local render at the requested offset.

| Requested t (s) | First byte (ms) | Envelope delay (ms) | RMS difference (dB) | Envelope correlation |
|---:|---:|---:|---:|---:|
| 0 | 1497 | 23 | −0.299 | 0.991 |
| 30 | 399 | 23 | −0.301 | 0.989 |
| 600 | 358 | 23 | −0.291 | 0.989 |
| 3600 | 318 | 23 | −0.296 | 0.992 |

All four passed the 2 s first-byte, ±1.5 dB RMS and 0.80 correlation checks.

## 6. Data model

SQLite through `bun:sqlite`, one file at `$DATA_DIR/hold-please.db`. The write rate is a few saves per minute at most, so the database uses the default rollback journal (`journal_mode=DELETE`, `synchronous=FULL`, `foreign_keys=ON`, `busy_timeout=2000`). A single file with no `-wal` or `-shm` sidecars is what the Dokploy volume backup copies (12.3). Presets live in code, not in the DB.

![hp-er](images/hp-er.svg)
*Figure 4. Data model*

> [!note]- Mermaid source for hp-er ([SVG](images/hp-er.svg))
> ```text
> erDiagram
>   scenes {
>     TEXT id PK "8 char base58"
>     TEXT hash UK "sha256 of canonical JSON"
>     INTEGER schema_v
>     TEXT scene_json "max 8 KB"
>     TEXT name "max 60 chars"
>     INTEGER created_at
>     INTEGER last_seen_at
>   }
>   llm_usage {
>     TEXT day PK "YYYY-MM-DD"
>     INTEGER fallback_calls
>   }
>   migrations {
>     INTEGER id PK
>     TEXT name
>     INTEGER applied_at
>   }
> ```


```sql
CREATE TABLE scenes (
  id           TEXT PRIMARY KEY,           -- 8 chars base58, from crypto.getRandomValues, retried on collision
  hash         TEXT NOT NULL UNIQUE,       -- sha256 hex of canonical JSON (sorted keys, schema defaults applied, name included)
  schema_v     INTEGER NOT NULL,
  scene_json   TEXT NOT NULL CHECK (length(scene_json) <= 8192),
  name         TEXT NOT NULL,
  created_at   INTEGER NOT NULL,           -- unix seconds
  last_seen_at INTEGER NOT NULL
);
CREATE TABLE llm_usage (day TEXT PRIMARY KEY, fallback_calls INTEGER NOT NULL DEFAULT 0);
CREATE TABLE migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL);
```

- **Immutability.** A saved scene never changes and cannot be deleted through the API. Editing creates a new row (a new link). This makes `/s/:id` and `/api/scenes/:id` cacheable forever and removes any update-conflict case. `/stream/:id` is `no-store` (8.3). The "My mixes" list (10.3) is local to the browser: renaming or removing an entry changes only that list.
- **Dedupe.** `POST /api/scenes` computes the hash first. If a row exists it returns that id. This stops spam from growing the table and keeps links stable.
- **Migrations.** Numbered `.sql` files in `apps/server/migrations/`, applied in order at boot inside a transaction, recorded in `migrations`. The scene JSON itself has `v`; an on-read upgrader (`upgradeScene(json)`) in `packages/scene` handles old versions, so stored JSON is never rewritten in bulk.
- **Retention.** At boot and daily: delete scenes whose `last_seen_at` is older than 365 days. `last_seen_at` is updated at most once a day per scene. Saves are refused with `503` above 200 000 rows.
- **Backup and restore.** One mechanism: Dokploy [Volume Backups](https://docs.dokploy.com/docs/core/volume-backups) of the named volume `hp-data` (not a bind mount) to S3, daily. The backup runs with `turnOff=false`: Dokploy copies the live volume as a tar and the application stays up. The tar lands at `hold-please/<appName>/hp-data-<timestamp>.tar` in the S3 destination and holds `hold-please.db` only (no `-wal` or `-shm`). The schedule is daily at 03:00 and keeps 14. Restore: download the tar, restore it into the volume `hp-data` with the app stopped, start, and run `PRAGMA integrity_check` (the app does this at boot and refuses to serve on failure). A restore drill passed: the tar was downloaded, `PRAGMA integrity_check` returned ok, and a fresh container from the image on a volume holding the restored database served the saved scene and `/healthz`. A copy taken during a commit could be torn; commits last milliseconds, and the previous daily backups remain as fallback (T12).

## 7. Director and timeline

### 7.1 What the director does

The director turns a few inputs (the director slice, section 7.4) plus a seed into a **timeline** for any time window: slow automation curves and **candidate** events. Curves describe the storm shape. Candidates are random events generated at the maximum rate any slider allows. The engine thins them against the live sliders. A slider move therefore never refetches or reshuffles the timeline, and raising a slider only adds events (each candidate carries a fixed acceptance number `u`), never removes or moves existing ones.

```ts
type TimelineChunk = {
  v: 1;
  dv: number;                 // DIRECTOR_VERSION that produced this chunk
  sliceHash: string;          // hash of the director slice, see 7.4
  seed: number;
  t0: number; t1: number;     // seconds on the scene clock; t = 0 at first play of this scene+seed
  curves: {                   // piecewise linear [t, value]
    intensity?: [number, number][];   // m(t): multiplier on rain.intensity, 0.3–1.6, one point per 3 s
    wobble?:    [number, number][];   // unit-depth intensity wobble, −1…1, one point per 2 s
    gust?:      [number, number][];   // unit-depth gust curve, 0–1, 1 s
    tdist?:     [number, number][];   // multiplier on the median thunder distance, 0.4–1.6
    distance?:  [number, number][];   // additive on rain.distance: 0.3·(1 − m), closer at higher intensity
    cloud?:     [number, number][];   // 0–1 absolute, visual only
  };
  events: (LightningCandidate | GustCandidate)[];
};
type LightningCandidate = {
  t: number; type: "lightning";
  u: number;                // acceptance number, uniform 0–1
  z: number;                // standard normal variate for the strike distance
  beta: number;             // Beta(2,2) variate for the energy
  bearing: number;          // −1 left … 1 right
  strokes: number;          // 1–6, 40–100 ms apart
  seed: number;             // sub-seed for the strike's thunder plan and bolt shape
};
type GustCandidate = { t: number; type: "gust"; u: number; amp: number; rise: number; fall: number };
```

Everything that depends on a user slider is applied by the engine, not the director:

| Slider | Applied by the engine as |
|---|---|
| `rain.intensity`, `rain.variability` | `i = clamp(intensity · m(t) · (1 + 0.4·variability·wobble(t)), 0, 1)` |
| `thunder.rate`, `rain.intensity` | acceptance `u < min(60, rate · g(i)) / 60` with `g(i) = clamp((i/0.6)², 0.05, 2.5)` |
| `thunder.distance`, `spread`, `power` | `distM`, `energy`, `level` from the candidate's `z`, `beta` (5.3.4) |
| `wind.gustiness` | gust depth, and gust acceptance `u < clamp(0.6·gustiness·m, 0, 1)` |
| `director.windCoupling` | wind multiplier `1 + windCoupling·(m − 1)` |

The Thunder tab shows `effectiveThunderRate = min(60, thunder.rate · g(i))` for the current intensity, so a rate of 1/min at a low-intensity moment is visibly lower.

### 7.2 Algorithms

Stateless by construction: no chunk needs the previous one, and every curve has a closed form in `t`. Smooth randomness comes from `noise1d(seed, x)` (hashed lattice values with cubic interpolation), evaluable at any `t`. Candidate events come from fixed 60 s bins: bin `b` is generated from `Rng(hash(seed, "ev", b))`. A chunk `[t0, t1]` generates bins `floor(t0/60) − 1 … floor(t1/60)` and keeps events inside the window, so a cluster that starts in the previous bin and leaks into this one is still there. Time-dependent director code uses the engine's deterministic math (3.2).

Storm profile `m(t)` and the thunder distance profile `tdist(t)`, with `u = t / arc` inside a cell (`arc = arcMin·60 s`):

| `evolution` | Intensity `m` | `tdist` | Notes |
|---|---|---|---|
| `static` | 1 | 1 | only the `wobble` variation |
| `building` | `0.35 + 0.65·smoothstep(0, 1, u)`, then 1 | `1.6 − 0.6·min(u, 1)` | `loop` has no effect |
| `passing` | cell `n = floor(t/P)` with period `P = 1.4·arc`; in-cell `u = (t − n·P)/arc`; for `u ≤ 1`: `0.3 + peak_n·sin²(πu)`, otherwise 0.3. `peak_n = 0.9·(0.75 + 0.5·h(seed, n))` | in-cell `1.6 − 1.2·sin(πu)` (far, close, far), in the gap 1.6 | With `loop` off only cell 0 exists. Cell `n` is a closed form, so a chunk at t = 3 h needs no history. |
| `random` | `clamp(exp(0.35·noise1d(seed, t/90 s)) + Σ cells, 0.3, 1.6)`. Each 60 s bin `b` holds a cell with probability 1/8 (`hash(seed, "cell", b)`), start `60b + 60·U`, length `D_b` uniform 60–120 s, contribution `0.5·sin²(π(t − start)/D_b)`; bins `b−2 … b` are checked at time `t` | `clamp(1.2 − 0.4·(m − 1), 0.4, 1.6)` | the default |

`tdist` is applied per strike: the engine reads the curve at each strike's flash time, so strikes in one storm get their own `d_med`, and the spread then places each strike around it.

`wobble(t) = clamp(0.65·noise1d(seed+2, t/23 s) + 0.35·noise1d(seed+3, t/7 s), −1, 1)`. The gust curve is `gustCurve(t) = clamp(0.5 + 0.5·noise1d(seed+1, t/6 s), 0, 1)`.

Lightning candidates: a Neyman–Scott cluster process at the **maximum** rate, with no dependence on any slider.

```
candidate flash rate = 60/60 = 1 per second (the top of the thunder.rate range, which is also the cap on accepted strikes)
parent rate          = 1 / 1.8 per second       // 1.8 = mean flashes per cluster
cluster              = 1 + Poisson(0.8) flashes, offsets Exp(mean 8 s), min gap 0.8 s
flash                = { u: U(0,1), z: N(0,1), beta: Beta(2,2), bearing: U(−1,1), strokes: 1 + Poisson(2), seed }
```

Gust candidates: Poisson, 5 per minute, each with `u`, `amp` U(0.3, 1), rise 1–3 s, fall 2–6 s.

The engine accepts a lightning candidate when `u < min(60, thunder.rate · g(i)) / 60`. The effective rate is `min(60, thunder.rate · g(i))` strikes/min, so the expected accepted rate equals `thunder.rate · g(i)` per minute while `rate · g(i) ≤ 30` and saturates at 60 above that; a rate of 0 accepts nothing. At the default (`rate` 1, `i` 0.5) the acceptance is 1.2 %, which is `1/min · g(0.5) = 0.69/min` out of 60 candidates a minute. Within a cluster, flashes are at least 0.8 s apart (the director's min gap).

### 7.3 Where the director runs: decision

| | A. Timeline chunks over HTTP (pure function, client fallback) | B. WebSocket per client | C. SSE per client | D. Client-only |
|---|---|---|---|---|
| Server cost per listener | one small request per 5 min | open socket + timer per listener | same as B | none |
| Survives server restart, deploy, flaky mobile | yes, chunk in hand + local fallback | reconnect + resync logic | reconnect, simpler | yes |
| Offline | yes (local director) | no | no | yes |
| Slider edits | no network at all (the engine thins candidates) | push | push | instant |
| Traefik, proxies, Dokploy | plain HTTP | upgrade handling | long-lived connection, buffering risk | none |
| Plugs in non-local intelligence (weather API, LLM arcs) | yes, the server returns a different chunk under a new `dv` | yes | yes | no |
| Complexity | low | high | medium | lowest |

**Decision: A.** The `TimelineSource` interface in the web app has two implementations, `RemoteTimeline` (default) and `LocalTimeline` (the same `director()` function, running in the page). The client asks the server first with a 2 s deadline, including one retry after 200 ms on a network or server error, and falls back to the local source without any user-visible change. Both implementations return the same chunk for the same `(dv, slice, fromSec, durSec)`, so switching between them mid-playback never changes the sound.

While the director is shared pure code, the remote endpoint returns exactly what the local one computes. It exists so that the server path is in place for directors that need data the browser should not have (real weather for the user's location, LLM-written arcs, curated storm timelines), and because the stream renderer calls the same function in process. The web app works with the local source alone.

### 7.4 Caching and invalidation

- **Director slice:** `seed`, `director.evolution`, `director.arcMin`, `director.loop`. Nothing else affects a chunk: all intensity, thunder, wind and visual sliders are applied by the engine (7.1). A chunk is a function of `(DIRECTOR_VERSION, slice, fromSec, durSec)`.
- **Version.** `DIRECTOR_VERSION` (currently 3) is an integer exported by `packages/scene` and bumped on any change that alters director output. Every chunk carries it as `dv`, and it is part of the request and the cache key. If the server's version differs from the client's request, it answers `409 director_version` and the client keeps using its own local source. The engine host discards chunks whose `dv` does not match its bundle.
- **Server cache.** In-memory LRU capped at 256 entries and 5 MiB of serialized chunk data by default keyed on `(dv, slice, fromSec, durSec)`. Generation takes well under a millisecond per 300 s chunk, so the LRU is a courtesy. The POST response carries an ETag for the serialized chunk and uses `Cache-Control: no-store`.
- **Client.** Prefetch the next chunk when 60 s of the current one remain. An edit to a slice field is debounced by 400 ms, then chunks starting after `now + 20 s` are dropped, the playing one is kept and the following ones are refetched. The engine cross-fades curves over 2 s where the new chunk takes over (5.1). Slider edits never touch the timeline.
- **Chunk size:** 300 s. About 290 lightning candidates, 25 gust candidates and six curves: about 45 KB JSON, about 13 KB gzip.

![hp-seq-play](images/hp-seq-play.svg)
*Figure 5. Play in the browser with director chunks*

> [!note]- Mermaid source for hp-seq-play ([SVG](images/hp-seq-play.svg))
> ```text
> sequenceDiagram
>   autonumber
>   participant U as User
>   participant W as Web app
>   participant K as AudioWorklet engine
>   participant S as Server
>   U->>W: tap Play
>   W->>W: AudioContext.resume, load worklet
>   W->>K: setScene(scene, seed)
>   W->>S: POST /api/director/timeline  dv, slice, fromSec=0, durSec=300
>   S-->>W: chunk 0: curves + candidate events, dv
>   W->>K: pushTimeline(chunk 0)
>   K-->>U: audio
>   Note over W: at t = 240 s prefetch next chunk
>   W->>S: POST /api/director/timeline  dv, slice, fromSec=300, durSec=300
>   alt server answers
>     S-->>W: chunk 1
>   else timeout 2 s or offline
>     W->>W: local director builds chunk 1 (409 director_version also lands here)
>   end
>   W->>K: pushTimeline(chunk 1)
>   U->>W: moves a slider
>   W->>K: setParams(patch, ramp 0.3 s)
>   Note over W,K: only seed, evolution, arcMin or loop change the slice: then drop chunks later than now + 20 s and refetch after a 400 ms debounce
>   K-->>W: events at 30 Hz: lightning, glass hits, meters
>   W->>W: flash at t, thunder arrives at t + r_min / c (c from temperature, delayMode realistic or compressed)
> ```


## 8. Server

### 8.1 Routes

All JSON, UTF-8. Errors are `{ "error": { "code": string, "message": string } }`. Body limits via Hono `bodyLimit`.

| Method + path | Request | Response | Limits |
|---|---|---|---|
| `GET /healthz` | – | `200 {ok:true, version, db:true, renders:n}` | none |
| `GET /api/presets` | – | `{ presets: [{id, name, blurb, scene}] }` | cacheable 1 h |
| `POST /api/scenes` | `{ scene }` (≤ 8 KB) | `201 {id, url:"/s/k3F9xQ2m", shareUrl:"https://hold-please.madpin.dev/s/k3F9xQ2m", created:true}`; `200` with `created:false` for an existing hash | body 16 KB, 20/h per IP |
| `GET /api/scenes/:id` | – | `{ id, scene }`, `ETag` | `Cache-Control: public, max-age=31536000, immutable`; 120/min |
| `POST /api/director/timeline` | `{ dv, slice:{seed, evolution, arcMin, loop}, fromSec, durSec }` (`durSec` ≤ 600, `fromSec` ≥ 0) | `TimelineChunk`; `409 director_version` | body 1 KB, 120/min |
| `POST /api/nl` | `{ prompt, base? }` (alias `scene`) + the `hp_llm` cookie | `{ scene, source, model, clamped: string[], usage? }` | body 4 KB, prompt ≤ 500 chars, 20/h per IP |
| `GET /api/llm/status` | – | `{ connected, provider, model?, host?, source:"user"\|"server"\|"none" }` | |
| `POST /api/llm/openrouter/exchange` | `{ code, verifier }` | `200 {connected:true}` + `Set-Cookie: hp_llm` | 10/h per IP |
| `POST /api/llm/connect` | `{ baseUrl, key, model }` | `200 {connected:true}` + `Set-Cookie: hp_llm`; 400 for a blocked URL | 10/h per IP |
| `DELETE /api/llm/connect` | – | `204`, clears cookie | |
| `GET /stream/:id` (alias `GET /stream/:id.mp3`) | query `f?` (`mp3` default, `opus`), `seed?`, `t?`, `sleepMin?` | `200 audio/mpeg` or `200 audio/ogg; codecs=opus`, chunked, endless, `Cache-Control: no-store`; `400 bad_format`; `406 format_unavailable` | 10 connects/min per IP, 503 at cap |
| `GET /s/:id` | – | `index.html` with scene-specific `og:title`/`og:description` | |
| `GET /*` | – | static web app, hashed assets `immutable`, `index.html` `no-cache` | |

CORS: same-origin only. The app is served from `https://hold-please.madpin.dev` (`PUBLIC_URL`) and calls only that origin, so the server sends no `Access-Control-Allow-*` headers. The Vite dev server proxies `/api` and `/stream` to the Bun server, so no CORS configuration exists in development either. State-changing requests also require header `X-HP: 1`, a cheap CSRF guard on top of `SameSite=Lax`, and are rejected with 403 when an `Origin` header is present and is not the `PUBLIC_URL` origin, or when a `Sec-Fetch-Site` header is present and is neither `same-origin` nor `none`. Stream requests from Alexa and other non-browser clients carry no `Origin` and are not affected.

Example, save and timeline:

```http
POST /api/scenes
{ "scene": { "v":1, "name":"Tin roof, far thunder", "seed":482113, "rain":{"intensity":0.55}, "surfaces":{"metal":0.9} } }

201 { "id":"k3F9xQ2m", "url":"/s/k3F9xQ2m", "shareUrl":"https://hold-please.madpin.dev/s/k3F9xQ2m", "created":true }

POST /api/director/timeline
{ "dv":2, "slice":{ "seed":482113, "evolution":"random", "arcMin":20, "loop":true }, "fromSec":300, "durSec":300 }

200 { "v":1, "dv":2, "sliceHash":"9f2c…", "seed":482113, "t0":300, "t1":600,
      "curves":{ "intensity":[[300,1.02],[303,1.05]], "wobble":[[300,0.12],[302,0.18]], "gust":[[300,0.1],[301,0.14]] },
      "events":[{ "t":331.4, "type":"lightning", "u":0.0182, "z":0.41, "beta":0.62, "bearing":-0.3,
                  "strokes":3, "seed":88123012 }] }
```

Rate limiting: in-memory token bucket keyed by client IP (single process, so no shared store). When the nearest peer (the last `X-Forwarded-For` entry, which Traefik appends, or the socket address) is in Cloudflare's published ranges, the client is a valid `CF-Connecting-IP`. Otherwise it is the entry `TRUST_PROXY_HOPS` from the right in `X-Forwarded-For` (Cloudflare then Traefik is 2; Traefik alone is 1). A request without a usable entry uses the socket address. IPv4-mapped IPv6 counts as IPv4, and IPv6 clients are keyed by their /64. Each limiter holds at most 50 000 buckets and evicts the least recently used one when full. Buckets are pruned every minute. The origin should accept only Cloudflare: a client that reaches Traefik directly chooses the `X-Forwarded-For` entry 2 from the right.

### 8.2 Static and share pages

`/s/:id` reads the scene, substitutes `<title>`, `og:title` (scene name) and `og:description` (generated sentence like "Heavy rain, tin roof, thunder 3 km away") into the built `index.html`, and serves it with `Cache-Control: public, max-age=300`. The share link is `PUBLIC_URL` + `/s/:id`, for example `https://hold-please.madpin.dev/s/k3F9xQ2m`, and is also the page's `og:url`. No dynamic OG image in the POC; a static brand card is enough (T4).

![hp-seq-share](images/hp-seq-share.svg)
*Figure 6. Share link*

> [!note]- Mermaid source for hp-seq-share ([SVG](images/hp-seq-share.svg))
> ```text
> sequenceDiagram
>   autonumber
>   participant A as Browser A
>   participant S as Server
>   participant D as SQLite
>   participant B as Browser B
>   A->>S: POST /api/scenes  scene JSON
>   S->>S: validate, canonicalize, sha256
>   S->>D: SELECT by hash
>   alt not found
>     S->>D: INSERT id, hash, json
>   end
>   S-->>A: id, url /s/k3F9xQ2m
>   A->>B: send https://hold-please.madpin.dev/s/k3F9xQ2m
>   B->>S: GET /s/k3F9xQ2m
>   S->>D: SELECT scene
>   S-->>B: index.html with og:title, og:description
>   B->>S: GET /api/scenes/k3F9xQ2m
>   S-->>B: scene JSON
>   B->>B: show Tap to play, then local synthesis
> ```


### 8.3 Server-side rendering and streaming

A **Broadcast** is one engine plus up to two stream formats, MP3 and Ogg Opus, each with its own encoder and ring buffer. It is shared by every listener of the same `sceneId + seed`.

- **Formats.** `f=mp3` (the default) is the stream every client can play: Alexa, Cast, every iOS version and all browsers. `f=opus` is Ogg Opus, an optional second format for browsers that report they can play it (10.2). A format's encoder and ring buffer are created when its first listener joins, so a format nobody listens to costs nothing. The codec decision and the encoders are in 8.4.
- **Cost and cap.** Measured on production (5.5), one distinct broadcast costs about 5 % of one core and about 8 MiB, and listeners of the same broadcast cost only the MP3 fan-out. The local Alpine Opus encode benchmark used 1.94 % of one core (5.5). Broadcast ticks run on the Bun main thread, so all renders share the container's core(s) whatever the host's core count. Renders should stay at or below half a core, leaving the rest for API requests and the event loop: `MAX_RENDERS = floor(0.5 × min(cpu_limit, 1) / 0.054)`, because the render loop is one thread and cannot use more than one core. With a 1 CPU limit that gives 9 at the measured steady-state high end; memory gives about 22 ((256 − 15 base − 64 safety) / 8 MiB), so CPU binds. The default stays `2` as the conservative small-box value (about 10 % of a core at the cap). On 1 CPU the recommended value is `MAX_RENDERS=8` (about 43 % of a core at the measured steady-state high end, about 80 MiB). A request that would start a broadcast beyond the cap gets `503` with `Retry-After: 30`. Joining an existing broadcast always works up to `MAX_LISTENERS` (default 50 per broadcast). The 5 % figure is MP3 only. It excludes the Opus encoder, which is unmeasured in production and may add about 2 % of a core per broadcast with Opus listeners, so the `MAX_RENDERS=8` recommendation covers MP3 listeners and should be lowered if many listeners use Opus. This limit applies to every user of the stream path, including lock-screen background play (10.2) and Alexa (8.6).
- **Key and position.** Key `sceneId:seed`. Scenes are immutable, so the key never goes stale, and unmodified presets share one broadcast across all users. A new broadcast starts its scene clock at the request's `t` (seconds, default 0). The web app always passes the current local scene time when it hands off to the stream, so a background switch continues the storm where it was. A request that joins an existing broadcast hears that broadcast's current position and `t` is ignored, so a handoff into someone else's broadcast of the same scene lands at a different point of the arc.
- **Sample rate.** The broadcast renders at 48 kHz stereo for both formats. Opus accepts only 8, 12, 16, 24 and 48 kHz, 48 kHz is a valid MPEG-1 Layer III rate, and it is also the usual browser output rate. Whether Alexa accepts 48 kHz MP3 is unverified (T17); if it does not, the MP3 path adds a resampler to 44.1 kHz.
- **Tick** every 100 ms: render until `framesRendered ≥ (elapsed + 1.0 s)·sampleRate` (1 s of lead keeps the pump from starving when the event loop stalls), feed the director chunk to the engine (the broadcast calls `director()` in process, 300 s chunks, one ahead), then encode for each format that has listeners and push the output to its subscribers. MP3 frames are 1152 samples (24 ms). Opus frames are 960 samples (20 ms); the remainder of a tick carries over to the next one. The engine's Float32 output goes to the MP3 encoder unchanged and to the Opus encoder as Int16, the input type that was tested (T15).
- **Late joiner, MP3:** gets the last 4 s of MP3 frames from the ring buffer in a burst so playback starts immediately, then live frames. MP3 frames are self-contained enough that a decoder re-syncs on the first frame header. (The bit reservoir can clip the first frame or two: harmless for noise.)
- **Late joiner, Opus:** the ring holds raw Opus packets, not Ogg pages. Each Opus subscriber has its own Ogg muxer (8.4). It writes `OpusHead` and `OpusTags`, then pages of about 100 ms built from the last 4 s of packets, then live packets, with the granule position counting from 0 for that subscriber. Every Opus response is therefore a well-formed Ogg stream from its first byte and no client sees a granule-position jump. The decoder needs a few frames to converge on the first packets, which is harmless for noise. A muxer costs one CRC per page.
- **Backpressure:** each subscriber is a `ReadableStream` controller. If `desiredSize` shows more than 8 s of unread bytes (128 KB at 128 kbps MP3, about 80 KB for Opus at 80 kbps), the subscriber is closed. A slow phone cannot grow memory.
- **Sleep option:** `sleepMin` (5–480) makes the server end that subscriber's response after that time. A broadcast is encoded once for everyone, so there is no per-subscriber fade; the web app fades the media element's volume where the platform allows it (not on iOS) and then pauses.
- **Idle shutdown:** no listeners for 30 s → stop the timer, free the engine and the encoders, log one line. An Opus encoder is also freed on its own after 30 s without Opus listeners.
- **Seed.** The seed is optional; absent means the saved scene's own seed, so a shared stream URL maps to one broadcast. Free seeds are allowed but count against the cap and a limit of 2 new broadcasts per IP per 10 minutes, otherwise anyone could walk the seed space and spend CPU.
- **Saved scenes only.** The stream needs a saved scene id. When the user taps "Play in background" on an unsaved scene, the page saves it first (`POST /api/scenes`, deduped by hash).
- **Format selection.** `GET /stream/:id?f=mp3|opus`. A missing `f` means `mp3`. `/stream/:id.mp3` is an alias for `f=mp3` for clients that read the file extension; the Alexa URLs use it. The `Accept` header is not used: players send varied or wildcard values, and a wrong guess would give a client a codec it cannot play. An unknown `f` gets `400 bad_format`. `f=opus` with `STREAM_OPUS=0` gets `406 format_unavailable`, and the client falls back to MP3.
- **Response headers:** `Content-Type: audio/mpeg` for MP3 and `audio/ogg; codecs=opus` for Opus, `Cache-Control: no-store`, `X-Accel-Buffering: no`, `icy-name: hold-please <scene name>` (MP3 only). No Content-Length (chunked), no ICY metadata blocks. Bun `idleTimeout` is raised to 255 s; the stream sends data every 100 ms so it never idles. Traefik passes streamed bodies through unless a buffering middleware is added, so none is.
- **Format parameters.** These are starting values for the listening tests in section 13.
  - MP3: 48 kHz stereo, 128 kbps CBR (constant `STREAM_MP3_KBPS`), 160 kbps if the rain hiss sounds swishy. CBR keeps frame sizes constant for shared broadcasts and late joins; VBR and ABR are avoided (design judgement, not from a source). 96 kbps is the minimum for noise-like material. Bandwidth is 16 KB/s, 57 MB/h per listener.
  - Opus: 48 kHz stereo, VBR with a target of 80 kbps (range 64–96, constant `STREAM_OPUS_KBPS`), `application: audio`, `signal: music`, fullband, complexity 8–10, 20 ms frames. Not below 64 kbps, because the rain hiss would be lowpassed or smeared. Bandwidth is about 10 KB/s, 36 MB/h per listener: 37 % less than MP3 at 128 kbps and 50 % less than at 160 kbps.

![hp-seq-stream](images/hp-seq-stream.svg)
*Figure 7. Stream for a voice app, a lock-screen handoff or a "listen via URL" link*

> [!note]- Mermaid source for hp-seq-stream ([SVG](images/hp-seq-stream.svg))
> ```text
> sequenceDiagram
>   autonumber
>   participant X as Alexa or browser audio tag
>   participant H as Hono /stream
>   participant R as Broadcast registry
>   participant E as Broadcast: engine + encoders
>   X->>H: GET /stream/k3F9xQ2m?f=mp3&t=372&sleepMin=60
>   Note over X,H: Alexa always asks for f=mp3.<br/>A browser asks f=opus only if<br/>canPlayType says Ogg Opus plays.
>   H->>H: per-IP limits, check f (400 unknown, 406 opus off)
>   H->>R: get or create broadcast for sceneId+seed
>   alt new and renders < MAX_RENDERS
>     R->>E: start timer at scene time t, 100 ms ticks, 1 s ahead
>   else joining a running broadcast
>     R-->>H: t is ignored, join at the live position
>   else new and at the cap
>     H-->>X: 503 Retry-After 30
>   end
>   R-->>H: subscribe to the f ring, burst of the last 4 s
>   H-->>X: 200 audio/mpeg, or audio/ogg Opus with OpusHead + OpusTags first
>   loop every 100 ms
>     E->>E: director events, engine.render at 48 kHz
>     E->>E: encode MP3, and Opus only while it has listeners
>     E-->>H: MP3 frames or Opus packets to the subscribers of that format
>   end
>   Note over H: Opus: one Ogg muxer per subscriber, granule position from 0
>   Note over H: subscriber backlog over 8 s: close it
>   Note over H: sleepMin elapsed for this subscriber: close it
>   X--xH: disconnect
>   H->>R: unsubscribe
>   R->>E: no listeners for 30 s: stop, free engine and encoders
> ```


### 8.4 Stream codecs and encoders: decision

#### Codecs

MP3 is the universal stream. Ogg Opus is an optional second stream for browsers.

| Codec | Verdict | Reason |
|---|---|---|
| MP3 (`audio/mpeg`, chunked, no `Content-Length`) | **Every client** | The only codec that every target accepts. Alexa long-form audio lists AAC/MP4, MP3, PLS, M3U/M3U8 and HLS (no Opus, no Ogg). Cast and all iOS versions play it, and so do all browsers. The patents expired (US, April 2017). MDN recommends at least 128 kbps for stereo. |
| Ogg Opus (`audio/ogg; codecs=opus`) | **Optional, for browsers** | Royalty-free, VBR, 6–510 kbps. In the HydrogenAudio listening tests on music (on the [Opus comparison page](https://opus-codec.org/comparison/)), Opus at 96 kbps beat MP3 at 136 kbps. No test on rain or thunder exists, so the blind A/B in section 13 decides the bitrate and whether the tier ships. Plays in Chrome, Edge, Firefox, Android Chrome and desktop Safari. iOS Safari plays Ogg Opus only from 18.4 ([WebKit](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/)). Alexa does not list it and Apple HLS has no Opus, so Opus alone would break both. |
| WebM Opus | Not used | Needs a Matroska live muxer. Ogg is simpler to write by hand, and WebM's only gain is slightly older Safari support (unverified for live streams). |
| AAC (ADTS, or fMP4 in HLS) | Not built | No clean permissive encoder for JS or WASM. fdk-aac's licence is not GPL-compatible and has no patent grant. ffmpeg's native `aac` encoder is LGPL but weaker, and would add tens of MB and a subprocess. HLS adds a playlist, a segmenter and CORS. Revisit (HLS + AAC-LC through ffmpeg) only if J10b shows that MP3 in an `<audio>` element misbehaves on a locked iPhone. |
| xHE-AAC / USAC | Rejected | Only Apple HLS lists it (fMP4 only). No open-source encoder and no `<audio>` support found. |
| LC3 | Rejected | No web, Alexa or Cast support found. |

Firefox on Linux truncates Ogg Opus files longer than 12 h 35 min (Firefox bug 1810378, noted on the [MDN containers page](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers)). That is a file and seeking issue; whether it affects a 24/7 live stream is to be checked (T18). Cast lists Opus and the Ogg container, but nothing on the default receiver with an endless Ogg Opus stream, so casting uses MP3 until T14 is resolved.

#### MP3 encoder

From the measurements in 5.5. The image must stay small and the encoder must run inside the Bun process. The encoder runs at 48 kHz, 128 kbps CBR.

| Option | Image impact | Throughput | Verdict |
|---|---|---|---|
| ffmpeg static binary or Alpine package | tens of MB, plus a subprocess per broadcast and pipe plumbing | fastest | Overkill: no muxing or filtering is needed |
| `lame` CLI (Alpine `lame` package) | small, still a subprocess | 65× | Works, but process management for no gain |
| `@breezystack/lamejs` | 0, pure JS, LGPL-3.0 | 28× | Fine as fallback |
| `wasm-media-encoders` | 0, inlined in the server bundle (a bundled server with Hono, bun:sqlite and the encoder was 230 KB) | 85× | **Chosen** |

Caveat: `wasm-media-encoders` was last published 2024-05 (0.7.0). If it breaks on a future Bun, swap in lamejs behind the same `Mp3Encoder` interface (`encode(l, r) → Uint8Array`, `flush()`); a test produced identical CBR sizes for both. Embedding LAME (LGPL) has obligations only if the repo or image is distributed (T5).

#### Opus encoder and Ogg muxer

All numbers are from a benchmark of 60 s of synthetic stereo noise at 48 kHz, 20 ms frames, Int16 input and 96 kbps (the design runs at 80 kbps), on Apple Silicon with Bun 1.4.2. Licences are from the npm registry.

| Option | Licence | Speed (× real time) | Size | Verdict |
|---|---|---|---|---|
| `@evan/opus` 1.0.3 (libopus, native and WASM) | MIT | Native 114× (complexity 10), 197× (complexity 5). WASM 101×. In an `oven/bun:1-alpine` container: about 102× (complexity 10), 175× (complexity 5) | About 3.5 MB unpacked: two WASM files (about 330 and 400 KB) and `.node` binaries for darwin, linux and win | **Chosen.** The native binary is glibc-linked and fails to load on musl (`ERR_DLOPEN_FAILED`, confirmed in Docker). The package catches that and falls back to WASM, which at about 100× is as fast as the MP3 encoder, so the image stays on alpine. Full encoder control API (bitrate, VBR, complexity, signal, bandwidth, frame duration). It produces raw Opus packets only. Last published 2024-02-11 and low on activity, but it is a thin wrapper. Tested with Int16 input; Float32 is untested (T15). |
| `opusscript` 0.1.1 (libopus 1.4 through Emscripten) | MIT | About 97× (94× in alpine) | About 950 KB | **Fallback** behind the same `OpusEncoder` interface (`encode(pcm) → packet`). Int16 `Buffer` input only. Last published 2023-10. |
| `wasm-media-encoders` | MIT (wrapper) | – | – | MP3 and Ogg Vorbis only, no Opus. |
| ffmpeg subprocess (`libopus`) | LGPL or GPL by build | – | Tens of MB | Not used, for the reasons in the MP3 table. |
| `@audio/encode-opus`, `@ts-audio/ogg`, `mediabunny` | – | not tested | – | Not vetted and not used. `mediabunny` is MPL-2.0, relies on WebCodecs for Opus and is heavy. |
| `node-opus`, `opus-recorder`, `opus-encdec`, `@discordjs/opus` | MIT | – | – | Stale (2019–2022), or a native binding with unchecked musl support. |

**Ogg muxer.** About 100 lines of TypeScript in `apps/server/src/ogg.ts`, written in house. It emits the `OpusHead` page (channel count, input rate, pre-skip taken from the encoder's lookahead) and the `OpusTags` page, then audio pages that each carry about 100 ms of packets (five 20 ms packets). The granule position counts 48 kHz samples, and the page checksum is CRC-32 with polynomial `0x04C11DB7`. One muxer instance exists per subscriber (8.3), so its state is a serial number, a page sequence number and a granule counter.

**Image and CPU.** The Alpine image copies `@evan/opus` and `opusscript` as external packages so their loaders can read the WASM files from disk. It drops the `@evan/opus` native binaries and grows from 87.5 MB to 89.3 MB (+1.74 MB). In a local arm64 Alpine container with Bun 1.4.2, 120 s of stereo noise at 80 kbps VBR and complexity 9 encoded at 50.7× real time with `@evan/opus` WASM and 49.6× with OpusScript. The primary backend used 19.4 ms of CPU per second of audio. The production CPU measurement is pending (T16).

**Client choice.** The web app picks the format (10.2). Opus is requested only where `canPlayType` says it plays; everything else gets MP3.

### 8.5 Pre-rendered files or HLS instead of a live stream: decision

| | Live shared MP3 broadcast | Cached long MP3 "episodes" with Range | HLS |
|---|---|---|---|
| First-byte latency | immediate | needs progressive render while serving (offline render is ~40× real time, so 60 min = 90 s to finish) | segment-based, ~10 s |
| Server cost | one render per scene+seed, live | render once per scene+seed+episode, then disk reads | segmenter + playlists |
| Seeking / resume (Alexa offset) | none: reconnect | yes | yes |
| Disk | none | 60 min at 128 kbps = 58 MB per episode, LRU | many small files |
| Moving parts | lowest | medium | highest |
| Works with Alexa AudioPlayer | probably (not verified) | yes | yes (HLS is listed) |

HLS would also be the route to an Apple-native stream, but only with AAC: Apple's HLS authoring specification lists AAC-LC, HE-AAC, xHE-AAC, ALAC, FLAC and APAC, and not Opus (8.4).

**Decision:** ship the live broadcast. It serves the browser fallback, the iOS lock-screen fallback and the first Alexa tests with one code path. If Alexa rejects an endless chunked response, add episodes: the engine and encoder are the same and the sink becomes a file written while it is served. Episode rendering uses `engine.setQuietWindows` so episode boundaries never cut a rumble.

### 8.6 Alexa

With `ALEXA_ENABLED=1`, `POST /alexa` verifies Amazon’s certificate chain, raw-body signature, timestamp and skill ID. Launch plays Drizzle on Leaves. Voice requests select a preset, describe a scene using the shared OpenRouter quota, or control playback. The token carries the saved scene ID, seed, sequence and retry count. Resume rejoins the live stream at offset zero.

An HMAC authenticates the scene ID and seed in each MP3 URL. Signed fetches share a 120/minute bucket and 40 concurrent listener slots across Amazon egress IPs. Render and per-broadcast listener caps still apply. Endless chunked playback (Q1) and 48 kHz on a real Echo (T17) remain unverified. See the [skill package](../alexa/README.md) for setup and audio requirements.

### 8.7 "OK Google" (future)

- Conversational Actions were turned down on June 13, 2023 ([Google: Conversational Actions sunset](https://developers.google.com/assistant/ca-sunset)). There is no Google equivalent of an Alexa custom skill that plays a stream URL.
- Documented by Google: **App Actions** for a native Android app ([overview](https://developers.google.com/assistant/app/overview)), and the experimental **AppFunctions** preview ([Android](https://developer.android.com/ai/appfunctions)). Whether a TWA/PWA wrapper qualifies is unverified (T7).
- **Casting:** the Remote Playback API can hand an audio element to a Cast device ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Remote_Playback_API)). With the stream URL this works on a Nest speaker or Chromecast, but it is tap-to-cast, not voice-launched.

A voice-launched "play rain with thunder" experience may not be available to a personal project at all. The realistic options are the Cast button or an Android app with App Actions (Q2). Alexa is the only assistant path with a clear design.

## 9. LLM scenes and key handling

### 9.1 Flow

![hp-seq-nl](images/hp-seq-nl.svg)
*Figure 8. Natural-language prompt to scene, with OpenRouter OAuth*

> [!note]- Mermaid source for hp-seq-nl ([SVG](images/hp-seq-nl.svg))
> ```text
> sequenceDiagram
>   autonumber
>   participant U as User
>   participant W as Web app
>   participant S as Server
>   participant O as OpenRouter or other endpoint
>   U->>W: Connect OpenRouter
>   W->>W: make code_verifier, S256 code_challenge, store verifier in sessionStorage
>   W->>O: redirect to openrouter.ai/auth?callback_url=https://hold-please.madpin.dev/llm/callback&code_challenge=...
>   O-->>W: redirect back with ?code=...
>   W->>S: POST /api/llm/openrouter/exchange  code, verifier
>   S->>O: POST /api/v1/auth/keys  code, code_verifier, S256
>   O-->>S: key
>   S-->>W: Set-Cookie hp_llm  sealed, HttpOnly, no DB write
>   U->>W: "light rain on a tin roof at night, far thunder"
>   W->>S: POST /api/nl  prompt, current scene (key only in the sealed cookie)
>   S->>S: open cookie, check limits, build system prompt from PARAMS
>   S->>O: POST /chat/completions  models[] free list, json_schema, else json_object, else prompt-only
>   O-->>S: JSON
>   S->>S: tolerant parse, merge onto defaults, clamp, strip unknown keys
>   S-->>W: scene + list of clamped fields
>   W->>U: preview, Apply or Play
> ```


OpenRouter OAuth PKCE, from [the OpenRouter docs](https://openrouter.ai/docs/guides/overview/auth/oauth):

1. Generate a fresh `code_verifier` per request, derive `code_challenge = base64url(sha256(verifier))`, keep the verifier in `sessionStorage` until the user returns (the docs allow this for the verifier; it is not a key).
2. Redirect (a page navigation, not a fetch) to `https://openrouter.ai/auth?callback_url=<PUBLIC_URL>/llm/callback&code_challenge=<c>&code_challenge_method=S256&state=<random>`. The docs require an `https://` callback for hosted apps; here it is `https://hold-please.madpin.dev/llm/callback` (`PUBLIC_URL` + `/llm/callback`, a route of the web app). Optional prefill params: `limit=5` (USD credit cap on the new key), `expiration=30-days`, `key_label=hold-please`. The user can change them.
3. OpenRouter redirects back with `?code=…&state=…`. The page checks `state`, then calls `POST /api/llm/openrouter/exchange {code, verifier}`.
4. The server calls `POST https://openrouter.ai/api/v1/auth/keys` with `{code, code_verifier, code_challenge_method:"S256"}` and gets `{key}`. The code is single-use and expires after 10 minutes.
5. The server seals the key (9.2) into a cookie and returns `{connected:true}`. The key is never sent back to the page and never written to disk.

The server serves `index.html` at the web callback route. The UI stores both verifier and state in `sessionStorage`, consumes them on return, and exchanges the code only if the returned state matches. Send JSON with `X-HP: 1`. Exchange returns `200 {connected:true}`, 400 for invalid input or a rejected code, 403 for CSRF, 413 above 1 KB, 429 with `Retry-After`, or 502 for an upstream failure. Read `GET /api/llm/status` for `200 {connected,provider,model?,source}`. Only a user cookie sets `connected:true`; a fallback key gives `source:"server"`, and no credentials gives `source:"none", provider:null`. Logout with `DELETE /api/llm/connect` and `X-HP: 1` for an empty 204.

The server calls `POST https://openrouter.ai/api/v1/chat/completions` with `Authorization: Bearer <key>`. For OpenRouter the body also carries the model list and routing options of 9.5. Attribution headers: `HTTP-Referer: https://hold-please.madpin.dev` and `X-OpenRouter-Title: hold-please` (the current header name in the [app attribution docs](https://openrouter.ai/docs/app-attribution); `X-Title` is accepted for backwards compatibility).

**Structured output.** The model is asked for a *complete* scene, because strict `json_schema` mode needs every property listed as required with `additionalProperties: false`.

- The LLM output schema is generated from `PARAMS`: every field of `rain`, `surfaces`, `thunder`, `wind`, `env`, `director`, `master`, `visual` and `name` is required, with `enum` values and `minimum`/`maximum` where the provider honors them. `v` and `seed` are not in it.
- The prompt includes the current scene and the `PARAMS` defaults and tells the model to copy values it has no reason to change.
- The server merges the answer onto the defaults, clamps every number to its range, strips unknown keys, and sets `v` and a fresh `seed`.
- Capability ladder, per connection: (1) `response_format: {type:"json_schema", json_schema:{name:"scene", strict:true, schema}}`, and for OpenRouter `provider: {require_parameters: true}` so requests route only to endpoints that support it ([structured outputs](https://openrouter.ai/docs/features/structured-outputs)); (2) if the endpoint rejects `response_format` with a 400, `response_format: {type:"json_object"}` with the schema described in the system prompt; (3) if that is rejected too, prompt-only. In modes 2 and 3 the reply goes through a tolerant parser: strip code fences, take the first balanced `{…}` (string-aware brace matching), `JSON.parse`. The mode that worked is sealed back into the cookie (kept in memory for the server fallback key) so later calls skip the probing. On OpenRouter every rung also sends the model list, reasoning setting, token limit and healing plugin of 9.5.

The route uses `Cache-Control: no-store`. Input errors use `invalid_request` (400) or `body_too_large` (413). A missing connection or rejected user key returns 401. Upstream payment, rate-limit and timeout errors return 402, 429 and 504. Missing endpoints and other upstream failures return 502. Exhausting the shared daily budget returns `429 fallback_quota_exhausted` with the seconds until UTC midnight.

### 9.2 Key handling

The OpenRouter docs say to store the key encrypted server-side or in a keychain and never to persist it in `localStorage`, `sessionStorage`, IndexedDB or cookies readable by JavaScript. The design needs no accounts and stores no keys on the server, so the key lives in a **sealed `HttpOnly` cookie**:

- Cookie `hp_llm` = `base64url(nonce ‖ AES-256-GCM(derivedKey, JSON{provider, baseUrl, model, mode, key, iat}))`, with a fresh 12-byte nonce and a 16-byte tag. HKDF-SHA256 derives the key from `SECRET` with empty salt and info `hold-please/hp_llm/v1`. The AAD is `hp_llm.v1`. Attributes: `HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=2592000`. HTTP local development omits `Secure`.
- `SECRET` is a required env var (32 bytes base64). In production the server refuses to start without it. In development it generates an ephemeral one and logs a warning. Rotating `SECRET` disconnects everyone.
- Every LLM call goes through the server. JavaScript on the page can never read the key (an XSS bug could only use it while the page is open), the DB never holds it, and the server keeps no per-user state. Logout deletes the cookie.
- Non-secret LLM prefs (provider, model) stay in `localStorage`.

A browser-direct mode (calling a localhost Ollama from the page) is not in the POC. A local model is reachable through the server only when `ALLOW_PRIVATE_LLM_HOSTS=1` is set and the server can route to it.

### 9.3 Custom OpenAI-compatible endpoints

Send `POST /api/llm/connect` with `X-HP: 1` and JSON fields `baseUrl`, `key` and `model`. Connect validates the URL and checks DNS without sending the key upstream. Success returns `200 {connected:true}` and sets the sealed cookie. Custom status includes the hostname, without the port or path.

- Supply an HTTPS base URL of at most 2048 characters. Paths are allowed, fragments are dropped, and the URL must have no query or credentials. Use 443 or a port above 1024 other than 8080.
- The original authority must contain a bracketed IPv6 literal, canonical dotted-quad IPv4, or an ASCII DNS name of at most 253 characters. DNS labels contain 1–63 letters, digits or hyphens, with no leading or trailing hyphen. The final label contains a letter. Alternate numeric IPv4 spellings, trailing dots, zone IDs, escaped hosts, backslashes, whitespace and control characters are rejected.
- At connect time and on each call, validate every A and AAAA answer. Empty answers and lists above 64 fail closed. Localhost and names ending in `.localhost`, `.local`, `.internal`, `.lan` or `.home.arpa` are blocked, including the suffix names themselves. Blocked IPv4: `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16` (cloud metadata), `172.16/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.88.99.0/24` (6to4 relay), `192.168/16`, `198.18/15`, `198.51.100/24`, `203.0.113/24`, `224/4` (multicast), `240/4`, `255.255.255.255`. Blocked IPv6 prefixes include `::/96` (including unspecified and loopback), `::ffff:0:0/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, `2002::/16`, `fc00::/7`, `fe80::/10`, `fec0::/10` (site-local), `ff00::/8`, `2001:db8::/32`, `3fff::/20` (documentation), `2001::/32`, `2001:2::/48`, `5f00::/16` and `100::/64`. Trusted installations can enable these addresses and local names with `ALLOW_PRIVATE_LLM_HOSTS=1`.
- On Bun 1.4.2, `node:https.request` connects through a custom `lookup` that supplies the validated IP. Each call opens a fresh connection with the original hostname for SNI, certificate verification and the HTTP Host header. DNS and response reading share one 30-second deadline. Requests and responses are limited to 256 KiB each. The transport rejects redirects and compressed responses.
- Connect returns `400 blocked_url` for URL, address or lookup failures and `400 invalid_request` for invalid fields or a session too large for the cookie. Keys are printable ASCII, up to 512 characters. Model names allow up to 200 characters. Other failures are `403 forbidden` for CSRF, `413 body_too_large` above 4 KiB and `429 rate_limited` with `Retry-After` at 10 requests/hour per IP. Transport errors use fixed messages and codes `blocked_host`, `invalid_url`, `dns_failed`, `too_large`, `timeout`, `redirect` or `upstream`.

### 9.4 Prompt and output safety

- The system prompt is generated from `PARAMS` (name, range, unit, meaning) plus 4 few-shot prompts → scenes, and says to return only the scene. The user text goes in the user message, wrapped as data.
- Output: tolerant `JSON.parse` → merge onto defaults → `SceneSchema.safeParse` with per-field clamp → strip unknown keys → `name` trimmed to 60 chars, control characters removed. The UI renders names as text only.
- If the model returns invalid JSON, one repair retry with the parse error. Then `422 llm_invalid`.
- The only thing the output can do is set numbers in known ranges. The scene has no output-volume field and the master limiter bounds loudness (5.3.6), so prompt injection can at worst produce an odd scene. The response includes `clamped: ["thunder.distance"]` so the UI can show what was adjusted, and the user previews before applying.
- The server fallback key (`OPENROUTER_API_KEY`) is optional. If set, users without a connection get 5 prompts per hour per IP, and the whole site gets `LLM_FALLBACK_DAILY` upstream requests per day (default 40, counted in `llm_usage`; 9.5 explains the number). With no key and no user connection, the prompt box shows "Connect OpenRouter" and nothing else breaks.

### 9.5 Default models and free-tier limits

NL scenes default to free OpenRouter models, so trying the feature costs nothing. The model list is configuration (`LLM_MODELS`), because free model ids change every few weeks.

**Default list.** Comma-separated, in order. The server sends it to OpenRouter as the `models: [...]` fallback array: OpenRouter moves to the next entry on a rate limit, an unavailable endpoint or an unsupported parameter ([model variants](https://openrouter.ai/docs/guides/routing/model-variants/free)). Only `:free` ids are listed, because a paid id in the array would bill. A connected user starts on this list and can pick one model in Advanced. Custom OpenAI-compatible endpoints use the single model the user enters, with the 9.1 ladder and none of the OpenRouter extensions below.

| # | Model id | Role | Known risk |
|---|---|---|---|
| 1 | `nvidia/nemotron-3.5-super-vl:free` | Primary. Mixture of experts (12B active of 120B parameters), text-capable. The endpoint advertises `structured_outputs` and `response_format` and is served by NVIDIA | A multimodal "VL" reasoning model with no strict-JSON quality evidence found, so reasoning is turned down (below) |
| 2 | `z-ai/glm-5.3:free` | Fallback. The largest text-only free model with `structured_outputs`; 1M context | Reasoning model: 7 s (low) to 42 s (max) to first answer on Artificial Analysis. The free endpoint is a quantised (fp4) third-party one. Artificial Analysis marks the model deprecated in favour of GLM-5.4 |
| 3 | `google/gemma-4-31b-it:free` | Fallback. Dense 31B on Google AI Studio, about 3 s to first token without reasoning | The endpoint lists `response_format` but not `structured_outputs`, so it may only handle `json_object` and can be skipped on the strict `json_schema` rung (T21) |
| 4 | `openrouter/free` | Last resort. A router that picks a random free model among those that support the requested features | A different model on every call, so quality is inconsistent |

The list comes from OpenRouter's model list of 2026-12-17 (17 zero-priced models, 5 of them with both `structured_outputs` and `response_format`). No test calls were made, so the order is a judgement from metadata and third-party pages until the eval below has run.

**Request options** (OpenRouter connections):

- `models`: the list above.
- `provider: {require_parameters: true}`: a model whose endpoint cannot honour `response_format` is skipped, not run with the parameter silently ignored.
- `reasoning: {effort: "low"}`: reasoning dominates latency on these models. Whether each model honours it, and whether it stays routable together with `require_parameters`, is checked in J9c (T19).
- `max_tokens: 4096` (constant). A scene is well under 1 000 tokens, but a reasoning model's thinking counts against the budget, and truncated JSON cannot be repaired.
- `plugins: [{id: "response-healing"}]`: repairs trailing commas, markdown fences, preamble text and unquoted keys. It works on non-streaming calls only, and every NL call is non-streaming. It cannot repair truncation. The answer still goes through the zod parse and clamp of 9.4.

**Free-tier limits** ([OpenRouter limits](https://openrouter.ai/docs/api-reference/limits), [FAQ](https://openrouter.ai/docs/faq)):

- 20 requests per minute per account.
- 50 requests per day on an account with less than $10 of purchased credits, 1 000 per day with $10 or more (the docs effectively put the threshold near $9). The day is UTC. The counter is `free_model_daily_requests` in `GET /api/v1/key`.
- The docs do not say whether failed requests count. The server counts every upstream request it makes, including repair retries. A fallback inside one `models` call is not visible to it.
- Upstream providers can also answer 429 (with `X-RateLimit-*` headers), and a negative balance can answer 402 even for free models. The FAQ calls free models "usually not suitable for production use".

**Who shares which cap.**

- A user connected through OAuth uses their own OpenRouter account, so their own 20 per minute and 50 per day (1 000 with credit) apply, independent of everyone else.
- The server fallback key is one account. All users without a connection share its single daily cap. `LLM_FALLBACK_DAILY` defaults to 40, under the 50 per day of an account without $10 of credit; raise it to about 900 if the account has $10 or more. A token bucket of 15 requests per minute for the whole site keeps the key under 20 per minute, on top of 5 prompts per hour per IP. When the budget is spent, the prompt box says the shared free quota is used up for today and offers "Connect OpenRouter".

**Privacy.** Prompts sent to free models may be logged and used for training by the provider; one free endpoint's own description says so. OpenRouter keeps separate privacy settings for free and paid models, and the account behind a key may have to allow free-model use of prompts in its [privacy settings](https://openrouter.ai/settings/privacy), or requests can fail with "no endpoints" (T22). Only the prompt text and the current scene go to the model. The prompt box and the connect dialog show a one-line notice that free models may log prompts.

**Churn.** The free text models with structured output in the snapshot were all created between 2026-08 and 2026-12, so ids can disappear within weeks. The list is configuration, tried in order. OpenRouter also publishes `~…-latest:free` aliases (for example `~z-ai/glm-latest:free`, currently GLM-5.3). Keeping the list current is open question Q4.

**Eval.** J9c runs about 20 prompts through the real zod schema (`strict: true`, `require_parameters: true`) against every model in the list. The list is ordered by schema-valid rate, then by p50 latency, and the result is recorded in this section. Model results pending a key (script: `apps/server/scripts/nl-eval.ts`).


## 10. Frontend

### 10.1 Structure

Vite + React 18 + TypeScript, `zustand` for state, Radix primitives (slider, tabs, dialog, tooltip) for keyboard and ARIA behavior, plain CSS modules (no UI kit), no animation library: panel and slider motion is CSS transitions plus a handful of spring-eased `requestAnimationFrame` tweens. Initial JS budget: 250 KB gzip excluding the worklet bundle (engine ≈ 40 KB gzip, T2).

```
apps/web/src/
  main.tsx, App.tsx
  state/        store.ts (scene, transport, ui, prefs), persist.ts (localStorage, versioned)
  audio/        EngineHost.ts (AudioContext, worklet, port protocol), worklet.ts (processor, bundles engine),
                timeline.ts (TimelineSource: Remote + Local), outputGain.ts (volume, sleep fade),
                mediaSession.ts, streamPlayer.ts, benchmark.ts
  visuals/      Stage.tsx (canvas), renderer.ts (WebGL2), passes/{backdrop,glass,bloom,composite}.ts,
                shaders/*.glsl, lightning.ts (bolt geometry + flash envelope), quality.ts, VisualClock.ts
  ui/           GlassPanel, Slider, SurfaceMixer, ThunderPreview, PresetCarousel, PromptBar, ShareSheet,
                MyMixes, TransportBar, SleepChip, LlmConnect, Onboarding
  net/          api.ts (typed client over packages/scene types)
  routes: "/" and "/s/:id" (the same app; /s/:id fetches the scene first)
```

![hp-web-audio](images/hp-web-audio.svg)
*Figure 9. Frontend: audio graph and visual clock*

> [!note]- Mermaid source for hp-web-audio ([SVG](images/hp-web-audio.svg))
> ```text
> flowchart LR
>   subgraph main["Main thread"]
>     store["zustand store<br/>scene, transport, ui"]
>     host["EngineHost<br/>AudioContext, port messages"]
>     dirc["TimelineSource<br/>remote with local fallback"]
>     clock["VisualClock<br/>ctx.currentTime - latency"]
>     gl["WebGL2 renderer<br/>backdrop, rain-on-glass, post"]
>     ui["React UI<br/>glass panel, presets, prompt, share"]
>     ms["MediaSession + audio tag<br/>stream fallback"]
>   end
>   subgraph aw["AudioWorkletGlobalScope"]
>     proc["HoldPleaseProcessor<br/>engine.render, 128 frames"]
>   end
>   vg["GainNode<br/>volume + sleep fade"]
>   ctxout["AudioContext.destination"]
>   ui --> store
>   store --> host
>   dirc --> host
>   host -- "port: params, timeline" --> proc
>   proc -- "port: events 30 Hz, meters" --> host
>   proc --> vg --> ctxout
>   host --> clock
>   clock --> gl
>   store --> gl
>   ms -. "Play in background: stream with t and sleepMin" .-> ctxout
> ```


### 10.2 Audio in the browser

- `AudioContext` is created in the tap handler of the Play button (autoplay policy). `audioWorklet.addModule(workletUrl)` loads the bundle Vite builds from `worklet.ts` (`?worker&url`), which registers `HoldPleaseProcessor`. It owns one `Engine`, calls `engine.render` on each 128-frame `process()` and writes to the stereo output.
- Main thread → worklet over `port`: `{type:'scene'|'params'|'timeline'|'dropAfter'|'quality'}`. Worklet → main: `{type:'events'}` at 30 Hz with `lightning`/`glassHit` events (each stamped with the engine frame) and a `meters` message at 15 Hz (peak L/R, thunder activity) for UI glow.
- **Volume and sleep are client preferences.** The worklet feeds a `GainNode` that applies the user's volume (dB-tapered, stored in `hp.v1.prefs`) and the sleep fade. The sleep timer has `sleepMin` (0 = off, or 5–480) and `fadeSec` (5–120, default 30). At `sleepMin − fadeSec` the gain ramps to silence over `fadeSec`, and the page then calls `ctx.suspend()`. The sleep chip shows the countdown. None of this is part of the scene or its hash, and the server stream is unity gain (8.3).
- Scene time `t = ctx.currentTime − t0`, with `ctx.suspend()` for pause, so the timeline and the visuals share the audio clock and a pause freezes everything.
- **Quality tier.** The worklet starts at engine tier 2 and the page can send `{type:'quality', tier}`. The worklet has `currentTime` but no wall clock (`performance` is not exposed in `AudioWorkletGlobalScope`), so it cannot time its own `process()` calls. Tier selection therefore has two parts. A one-time benchmark on the main thread (`benchmark.ts`, about 1 s of `Engine.render` on a busy scene at start) measures × real time and picks the initial tier. Starting thresholds are tier 2 at ≥ 8× real time, tier 1 at ≥ 4×, else tier 0; the J5 Android benchmark sets the final numbers. The user can override with a manual Quality setting (Auto, High, Medium, Low) in Advanced. There is no runtime glitch detection.

**Mobile and background.**

- iOS Safari and Android Chrome need the tap. iOS stops Web Audio when the screen locks, and the ringer switch can mute Web Audio. Setting `navigator.audioSession.type = "playback"` where it exists ([MDN AudioSession](https://developer.mozilla.org/en-US/docs/Web/API/AudioSession), experimental, not Baseline) tells the browser this is media playback. Whether it keeps a Web Audio graph running on a locked iPhone is untested (Q3); J5 tests it on a device.
- The dependable background path is a real media element: "Play in background" switches to `<audio src="/stream/<id>?f=<mp3|opus>&t=<scene time>&sleepMin=<n>">`, stops the local engine, and sets `MediaSession` metadata and handlers (play, pause, stop). It needs a saved scene (the page saves it first, deduped by hash) and starts the broadcast at the current local scene time, not at 0, so the storm continues where it was (8.3). It uses a server render, so it is subject to `MAX_RENDERS`; at the cap the UI shows "busy, try again" and stays on local audio.
- **Stream format.** `streamPlayer.ts` asks the browser with `new Audio().canPlayType('audio/ogg; codecs=opus')`. A non-empty answer selects `f=opus`; an empty answer, or no answer, selects `f=mp3`. `MediaSource.isTypeSupported` is not used, because it describes the containers MSE accepts (fMP4, WebM) and not what a plain `<audio src>` plays. Three overrides apply: iOS and iPadOS always use MP3 until the real-iPhone lock-screen test of J10c passes (T13); a Cast or Remote Playback session uses MP3 (T14); and if an Opus request fails (`406`, or an `error` event before playback starts) the player retries once with MP3. Alexa never chooses: its URL names MP3 (8.6).
- After a media startup error, an abortable GET of the same URL reads the HTTP status and cancels the body. HEAD skips the server’s capacity check. The local engine keeps playing through startup, including the 8 s timeout and the MP3 retry.
- The first request adds 2.7 s for Opus or 4.5 s for MP3 to the local scene clock, based on Chromium measurements from request to `playing`. Later handoffs use the last measurement for that format, bounded to 0.1–6 s. A successful handoff fades local output over 650 ms and suspends the worklet. iOS starts the element at system volume.
- Visuals pause when the page is hidden. In the foreground they use the media clock at the requested scene offset. Stream playback has no lightning event feed, so worklet-driven lightning and drop events resume with local audio. “Resume here” seeks the local engine to the requested offset plus element time. A shared broadcast can be at a different position (8.3).
- The page keeps the existing sleep deadline and fades the element where volume control is supported. The stream receives the remaining minutes, clamped to its 5–480 min range. Changing the timer duration returns to local playback so the new deadline takes effect immediately.
- Before J5 closes, the engine benchmark is run on a mid-range Android phone (section 15).

### 10.3 Layout and controls

- Full-bleed canvas. On top, a floating **glass panel**: a dark scrim (about 80 % opaque) with `backdrop-filter: blur(28px) saturate(1.4)`, a 1 px light edge and a soft inner highlight, so every label keeps at least 4.5:1 contrast even over a lightning flash while the scene still shows through. Labels are at least 12 px and values 13 px. Desktop: right-hand column, 400 px, collapsible, ordered header (playback status and actions above a full-width, fitted scene title), transport, scenes, then the tabbed controls. Mobile: bottom sheet with three snap points from `sheet.ts`: peek (35 % of the viewport, at least 316 px, never above the viewport height: title, transport and the scene cards), half (62 %: adds the current tab's sliders and the prompt bar) and full (adds the tab bar and the scenes heading with previous/next). The sheet opens at peek, and returning to peek scrolls it back to the top. Touch targets are at least 44 px on coarse pointers.
- First load: the serif title, a one-line promise and a large **Play rain** button with a slow breathing glow, over a preset sky gradient and local CSS vignette. The card paints before the WebGL stage mounts. Pressing it ripples the button, dissolves the card (fade, blur, slight zoom) and the panel rows rise in sequence. Motion uses shared easing and duration tokens (`--ease`, `--ease-spring`, `--fast`, `--medium`, `--slow`); `prefers-reduced-motion` turns all of it off.
- Idle behavior: after 6 s without input the panel fades to 6 % opacity. On coarse pointers the sheet stays at 70 % opacity. Pointer, touch and keyboard activity wake it. Hide interface, H or a double tap on the background toggles immersive mode for this session. Its playback and Show controls dim after 2.5 s to 30 % opacity (50 % on coarse pointers). Escape restores the panel. Reduced motion disables idle dimming and entrance animations.
- The transport bar holds Play/Pause, mute, the volume slider, the sleep chip and background playback, which are client preferences (10.2).
- The preset strip centers the selected card as the scene title crossfades. The preset and tab strips fade only their scrollable edges and keep the selected item visible.
- Tabs (Radix): **Rain** (intensity, distance, drop size, variability, width, closeness), **Surfaces** (the `SurfaceMixer`: nine tiles, each an icon with a vertical level, live-drawn as small drop animations when active), **Thunder** (rate with the effective rate for the current storm intensity (a power-curve slider from 0 to 60 strikes/min), "now about 0.7 strikes/min", **strike distance** (one log-scale range slider over 0.1–40 km with a near and a far handle, at least ×2.28 apart; the handles are the 5th and 95th percentile of strike distance, and dragging them sets `thunder.distance` to their geometric mean and `thunder.spread` to match; the readout says "90% of strikes between 0.5 and 12 km · centre 2.4 km"; `thunder.spread` has no slider of its own), power, roll, sound delay Realistic or Compressed, and a "Preview strike" button that fires one flash at the configured distance and shows "sound arrives in 8.8 s"), **Wind**, **Place** (listener, space, temperature, reverb), **Storm** (evolution, arc length, loop for `passing`, wind coupling, a mini timeline drawn from the current chunk's `intensity` curve with the accepted lightning ticks), **Advanced** (tone, seed with dice and copy, visual settings, quality, sleep fade length, LLM connection). A control appears only when its `PARAMS` entry is marked available by the engine build, so the panel never shows a slider that does nothing.
- Sliders show human units: "120 m", "6.4 km", "3.2 mm/h (moderate rain)". Arrow keys step, shift-arrow big step, `Home/End`, double-click resets to default.
- `PromptBar`: a glass pill at the bottom, "Describe a scene…". Enter sends; a shimmer line shows pending; the result appears as a preview card (name, the parameter diff, clamped fields) with **Play** and **Keep**. With no model connected the pill is replaced by a "Connect an AI model to describe scenes" chip that opens the LLM connection in Advanced.
- `PresetCarousel`: horizontally snapping cards (the nine presets), each with a small procedural SVG scene (`SceneArt.tsx`: sky, one light source, silhouettes, rain) and a visible peek of the next card. Selecting a card scrolls only the card strip, never the sheet. Selecting crossfades audio over 1.5 s (`setScene(scene, 1.5)`) and the backdrop over the same time. The backdrop also fades slowly for a prompt-applied scene and its undo (the store's one-shot `transitionScene`, cleared by any other scene change); edits, saved mixes and shared scenes fade in 0.12 s (`crossfadeSeconds` in `state/crossfade.ts`).
- Tabs sit in one scrolling row with an indicator that slides to the active tab.
- **Save and share:** one button → `POST /api/scenes` → system share sheet (`navigator.share`) or copy link, with a toast. A saved scene is added to My mixes.
- **My mixes:** a sheet listing the scenes this browser has saved or opened from a link (up to 50, newest first, each stored with its scene JSON). Selecting one loads it. Rename changes only the local label and Remove deletes only the local entry. Server scenes are immutable and cannot be deleted: a shared link keeps working until the scene has not been opened for 365 days (section 6). Saving a scene under a new name creates a new scene, because the name is part of the hash.
- Keyboard: `Space` play/pause, `T` thunder preview, `[` `]` previous/next preset, `M` mute. There is no shortcut overlay in the POC. All controls are focusable with visible focus rings. The panel is `role="region"` with labelled groups. A live region announces "Scene loaded: …".
- Persistence: `localStorage` keys `hp.v1.scene` (current scene), `hp.v1.mixes` (My mixes), `hp.v1.prefs` (volume, sleep, fade, quality override, visuals mode, LLM provider and model; never keys). The version prefix lets later versions migrate or ignore.

### 10.4 WebGL rain on glass

Three passes, WebGL2, one full-screen triangle per pass.

1. **Backdrop** (render to a half-resolution RGBA8 texture, then `generateMipmap`). Procedural, no image assets: a vertical sky gradient from a 7-keyframe palette over `timeOfDay`, cloud darkening from the director's `cloud` curve, a hashed grid of soft **bokeh discs** (city lights at night: warm sodium and cool white, size and brightness jittered, slow twinkle; daytime has none), a darker horizon band, fog. Variants chosen by `env.listener`: open and porch (default), indoors (a dark window frame around the view), car (dark dashboard strip at the bottom edge), tent (warm translucent canvas tone). Lightning adds an additive sky flash (upward gradient bias) and a faint bolt drawn as a polyline (midpoint displacement from the event seed, 4 recursion levels) with glow. Because the glass pass samples mips, the bolt appears as a soft streak through the water, which looks better than a sharp one.
2. **Glass.** In the style of the well-known "Heartfelt" Shadertoy technique (T8): a height field built from (a) static beads in a jittered grid at 3 scales, each with its own radius, life and pop-in/out; (b) running drops, one per column cell, that creep and then slide down with a stop-and-go velocity profile, leaving a trail of tiny beads that fade; (c) a wipe term from `glass`. The normal is the height-field gradient. The refraction offset samples the backdrop mips: inside a drop the lookup is inverted and sharp (`lod 0.5`, offset `−n·k`), outside it is the blurred glass (`lod = 2 + 3·blur`). Wind slants the slide direction. Density follows `rain.intensity × m(t) × visual.glass`. The engine emits a `glassHit` event for every audible close drop on any surface (at most 30/s for visuals), and each one spawns a bead at `x = (pan + 1)/2`, so audible drops have a visible counterpart.
3. **Composite.** Bloom (3-level downsample chain, soft knee), vignette, a trace of chromatic aberration only during flashes, filmic tone map, 1-LSB triangular dither computed from a hash of the pixel coordinates and frame (procedural, no texture asset), and film grain scaled down at lower tiers.

**Lightning sync.** A `lightning` engine event at scene time `t` means the flash is at `t` and the sound arrives at `t + delay`, where `delay = r_min/c` for `realistic` and `r_min/(4c)` for `compressed` (5.3.4). The engine applies that delay itself. The `VisualClock` returns `ctx.currentTime − baseLatency − outputLatency`, so the flash coincides with the moment the audio that was scheduled at `t` would leave the speaker. The flash envelope is one rise (10 ms) and one decay (150–400 ms) with `strokes − 1` sub-flickers inside the first 400 ms folded into the envelope (no on/off cycle faster than 3 Hz is ever produced). Brightness `= visual.flash · energy · (1 − 0.5·dist_km/20)`. A bolt is drawn only for strikes closer than 8 km.

**Accessibility and safety.** [WCAG 2.3.1](https://www.w3.org/TR/WCAG22/) limits flashes to three per second. The flash limiter allows at most three visible flash onsets per second: a flash that arrives within 333 ms of one still visible is merged into it rather than dropped (before its peak the stronger strength wins plus a small boost and one more stroke; after its peak only the decay is stretched 20 %, so brightness never steps and the peak never exceeds the single-flash cap). The sound is never affected by merging and `prefers-reduced-motion` scales flash peak to 30 %, removes the bolt and slows drop motion by half. A **Visuals: off / calm / full** setting is always reachable (`off` is tier 0 below). If `prefers-reduced-motion` is set on first run the default is "calm".

**Performance.** Target 60 fps on an iPhone 12-class device and on integrated laptop GPUs at DPR ≤ 1.5. In Auto mode a short benchmark on the first frames picks tier 2 or 1 (mean render time above 10 ms on ≤ 4 cores, 15 ms otherwise, gives tier 1). After that `quality.ts` samples frame time in 2 s windows and only steps down: three windows in a row with a median above 20 ms drop one tier, no sooner than 60 s after start-up or a manual change and 120 s after the previous automatic step. It never steps back up within a session, because that would return to the cost that caused the drop. A tier change is crossfaded: the last frame at the old tier is copied to the `hp-ghost` canvas over the stage, which fades out over 1.2 s while the new tier renders underneath. The **Quality** setting in Advanced (Auto, High, Medium, Low) overrides the governor with a fixed tier; switching back to Auto resumes at the last automatic tier. Three visual tiers:

| Tier | Resolution scale | Passes | Drops |
|---|---|---|---|
| 2 (Full) | min(DPR, 1.5) | backdrop, glass, half-res bloom, composite | 3 bead scales + running drops + trails |
| 1 (Lite) | 0.6 | backdrop, glass, composite, no bloom | 1 bead scale, 12 running drops max |
| 0 (CSS) | CSS | static gradient + CSS animated rain streaks | – |

Rendering stops when the tab is hidden and the drop simulation advances by `min(dt, 50 ms)` after returning. WebGL2 missing or context lost → tier 0.

## 11. Security and abuse

| Risk | Control |
|---|---|
| LLM key theft | Sealed `HttpOnly` cookie, never in JS-readable storage; key never logged (log redaction on `Authorization`, `Cookie`); CSP below. |
| XSS | Strict CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`. `'self'` resolves to `https://hold-please.madpin.dev`, the only origin the page talks to. The page never calls another origin: the OpenRouter redirect is a navigation and the key exchange and all LLM calls go through the server. `'unsafe-inline'` for styles is needed by React inline style attributes. Names and prompts are rendered as text. No third-party scripts. |
| SSRF through custom endpoints | 9.3: address validation on every call, pinned connection, no redirects, size and time caps. |
| CSRF | `SameSite=Lax`, same-origin CORS (no `Access-Control-Allow-*` headers), required `X-HP: 1` header on `POST`/`PUT`/`PATCH`/`DELETE`, and a 403 for state-changing requests whose `Origin` is not `https://hold-please.madpin.dev` or whose `Sec-Fetch-Site` is present and neither `same-origin` nor `none`. |
| LLM cost | The default models are free (9.5), so normally nothing is spent. A user who picks a paid model spends their own OpenRouter credit (with the 5 USD / 30 day prefill on the key). The server fallback key is one account with one shared free-tier cap: it is limited per IP (5 per hour), site-wide per minute (15) and per day (`LLM_FALLBACK_DAILY`, default 40), and is off by default. |
| Prompt injection | Output is parsed by schema, merged onto defaults, clamped, never executed; at worst a weird scene. |
| CPU abuse via `/stream` | `MAX_RENDERS`, per-IP broadcast creation limit, listener cap, idle shutdown. |
| DB growth | Scene size cap 8 KB, hash dedupe, 20 saves/h/IP, 365-day retention, 200 000 row cap. |
| Scene-id guessing | 58⁸ ≈ 1.3·10¹⁴ ids; scenes are public by design (a link is the capability). Nothing private is stored. |
| Headers | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: autoplay=(self)`, and `Strict-Transport-Security: max-age=31536000` (no `includeSubDomains`) when `PUBLIC_URL` is HTTPS. |
| Privacy | No accounts, no analytics in the POC, IPs only in memory for rate limits. Logs contain method, path, status, duration. A 429 logs the limiter, how the client was identified, and the first 8 hex digits of an HMAC of the client key under a key derived from `SECRET`, never the IP. Errors log only the error class. Prompts sent to free models may be logged or trained on by the provider; the UI says so (9.5). |

## 12. Deployment

![hp-deployment](images/hp-deployment.svg)
*Figure 10. Deployment on Dokploy*

> [!note]- Mermaid source for hp-deployment ([SVG](images/hp-deployment.svg))
> ```text
> flowchart LR
>   subgraph clients["Clients"]
>     b1["Browser A"]
>     b2["Browser B"]
>     ax["Alexa cloud, future"]
>   end
>   subgraph host["Dokploy host"]
>     tr["Traefik<br/>hold-please.madpin.dev<br/>TLS, Let's Encrypt, :443"]
>     subgraph ctr["container hold-please  bun server.js  :3000"]
>       st["serveStatic<br/>web dist"]
>       ap["Hono routes<br/>/api  /stream  /healthz  /s/:id"]
>       bc["Broadcasters<br/>engine + MP3 encoder,<br/>Opus encoder while listened,<br/>at most MAX_RENDERS (default 2)"]
>       dbf[("SQLite file")]
>     end
>     vol[("named volume hp-data<br/>mounted at /data")]
>     s3["S3 destination<br/>Dokploy volume backup"]
>   end
>   gh["GitHub madpin/hold-please<br/>private, Dockerfile"]
>   or["openrouter.ai<br/>auth + chat completions,<br/>free models by default"]
>   b1 --> tr
>   b2 --> tr
>   ax --> tr
>   tr --> st
>   tr --> ap
>   ap --> bc
>   ap --> dbf
>   dbf --- vol
>   vol -.->|"scheduled backup"| s3
>   gh -->|"webhook, build"| ctr
>   ap -->|"server-side proxy"| or
>   b1 -->|"OAuth redirect"| or
> ```


### 12.1 Dockerfile

Multi-stage, one process, small final image. J0 ships a minimal version (a Hono server with a placeholder page and `/healthz`) and deploys it; later jobs only change what `bun run build` produces.

```dockerfile
# syntax=docker/dockerfile:1
FROM oven/bun:1-alpine AS deps
WORKDIR /repo
COPY package.json bun.lock ./
COPY packages/engine/package.json packages/engine/
COPY packages/scene/package.json  packages/scene/
COPY apps/web/package.json        apps/web/
COPY apps/server/package.json     apps/server/
RUN bun install --frozen-lockfile

FROM deps AS build
COPY . .
# web: vite build -> apps/web/dist ; server: bun build --target=bun --minify -> apps/server/dist/server.js
RUN bun run build

FROM oven/bun:1-alpine AS runtime
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
WORKDIR /app
COPY --from=build /repo/apps/server/dist/server.js ./server.js
COPY --from=build /repo/apps/server/node_modules/@evan/opus ./node_modules/@evan/opus
COPY --from=build /repo/apps/server/node_modules/opusscript ./node_modules/opusscript
COPY --from=build /repo/apps/server/migrations     ./migrations
COPY --from=build /repo/apps/web/dist              ./public
RUN mkdir -p /data && chown bun:bun /data
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz >/dev/null || exit 1
CMD ["bun", "server.js"]
```

Measured on a development laptop: `oven/bun:1-alpine` is 114 MB on disk (Bun 1.4.5). A bundled server with Hono, `bun:sqlite` and the WASM MP3 encoder inlined was a single 230 KB `server.js` and ran in that image with `wget` available for the healthcheck. The final image is the Bun base plus about 1 MB of server and the built web app (web `dist` size: T3), plus the external Opus packages (8.4). Dokploy builds this Dockerfile from the private repo `madpin/hold-please`. Pin the base by digest when the Dockerfile is written. `.dockerignore`: `node_modules`, `.git`, `**/dist`, `*.md`.

### 12.2 Environment

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | Listen port |
| `DATA_DIR` | `/data` | SQLite file |
| `PUBLIC_URL` | required | Public base URL, `https://hold-please.madpin.dev` in production (OAuth callback, OG tags, share and stream links, the allowed `Origin`) |
| `SECRET` | required in production | 32-byte base64 cookie sealing key. Not stored on the volume or in backups |
| `TRUST_PROXY_HOPS` | 1 | Trusted proxies in front of the app; the client is the `X-Forwarded-For` entry this far from the right. Production (Cloudflare, Traefik) uses 2. `CF-Connecting-IP` wins when the nearest peer is Cloudflare (8.1) |
| `MAX_RENDERS` | 2 | Concurrent live broadcasts (8.3). `0` disables streaming |
| `MAX_LISTENERS` | 50 | Listeners per broadcast |
| `OPENROUTER_API_KEY` | unset | Optional server fallback key; unset disables NL for users without their own connection |
| `LLM_MODELS` | `nvidia/nemotron-3.5-super-vl:free,z-ai/glm-5.3:free,google/gemma-4-31b-it:free,openrouter/free` | Comma-separated default model list, in order; sent as the OpenRouter `models` fallback array (9.5). Free ids only |
| `LLM_FALLBACK_DAILY` | 40 | Upstream requests per day on the fallback key, site-wide. Stays under the 50 per day of a free account; about 900 with $10 or more of credit |
| `STREAM_OPUS` | 1 | `0` turns the Opus stream format off (`f=opus` answers 406) |
| `ALLOW_PRIVATE_LLM_HOSTS` | 0 | Lift the SSRF address blocks (trusted setups only) |

Everything else is a constant in code: stream bitrates (MP3 128 kbps CBR as `STREAM_MP3_KBPS`, Opus 80 kbps VBR as `STREAM_OPUS_KBPS`), idle shutdown (30 s), scene retention (365 days), row cap (200 000), fallback limits (5 per IP per hour, 15 per minute site-wide), LLM request options (`max_tokens` 4096, `reasoning` effort low), log level.

### 12.3 Dokploy setup

Following Dokploy's docs on [build types](https://docs.dokploy.com/docs/core/applications/build-type), [domains](https://docs.dokploy.com/docs/core/domains) and [volume backups](https://docs.dokploy.com/docs/core/volume-backups).

1. New Application → Provider GitHub → repository `madpin/hold-please` (private, so the Dokploy GitHub integration needs access to it), branch `master`. Enable auto deploy on push.
2. Build type **Dockerfile**: Dockerfile Path `Dockerfile`, Docker Context Path `.`.
3. Environment: `PUBLIC_URL=https://hold-please.madpin.dev`, `SECRET=<openssl rand -base64 32>`, optionally `OPENROUTER_API_KEY`, `LLM_MODELS` and `LLM_FALLBACK_DAILY`.
4. Domains: host `hold-please.madpin.dev`, **container port 3000**, HTTPS with Let's Encrypt. The DNS record for `hold-please.madpin.dev` has to point at the Dokploy host before the certificate can be issued. The same host name is `PUBLIC_URL`, the CORS and CSP origin and the OpenRouter callback (`https://hold-please.madpin.dev/llm/callback`).
5. Advanced → Mounts → **Volume Mount**: name `hp-data`, mount path `/data`. Named volume, not bind mount, so Volume Backups work.
6. Volume Backups: schedule to an S3 destination, daily at 03:00, keep 14, `turnOff=false` (the volume is copied live and the application stays up). This is the only backup mechanism (section 6).
7. Advanced → Swarm → Health Check (`healthCheckSwarm`): `/healthz` every 10 s with 3 retries.
8. Replicas: **1**. The broadcast registry and rate-limit buckets are in memory and SQLite is single-writer; two replicas would split listeners across two renders of the same scene and double the limits.
9. Update order: **stop-first**. The application's swarm settings take `updateConfigSwarm` `{Order: 'stop-first', FailureAction: 'rollback', Parallelism: 1, Delay: 0, Monitor: 45s}`, set through the application API or Advanced → Swarm settings. `docker service inspect` on the host shows UpdateConfig order stop-first and failure action rollback (T11). A redeploy runs one container at all times, with about 5 s of 502 while the new task starts; a saved scene stays readable after. A deploy then has a few seconds of downtime but never two containers on the same SQLite file. With start-first the old and new container overlap briefly: file locking keeps the database valid, but both hold their own broadcasts and rate-limit buckets, and a new migration would run while the old schema is still serving. The POC uses stop-first.
10. Resources: memory limit 256 MB, CPU limit 1 (stream cost scales with `MAX_RENDERS`).

### 12.4 Resource estimate

| State | CPU | RAM | Basis |
|---|---|---|---|
| Idle | 0.05–0.15 % of one core | 14.7 MiB | measured on production with `docker stats` (5.5) |
| API traffic | negligible | +5 MB | JSON of a few KB; 10 000 concurrent browser listeners = about 35 timeline requests/s from the LRU |
| Each live broadcast, MP3 only | about 5 % of one core (4.6–5.4 % steady) | about 8 MiB above the base (24–28 MiB with one broadcast) | measured on production (5.5) |
| Opus format on a broadcast (while it has Opus listeners) | +1.94 % of one core locally | production increment unmeasured | local Alpine encode benchmark (5.5) |
| 2 broadcasts (default cap) | 10–10.5 % of one core steady. Output is 16 KB/s per MP3 listener and 10 KB/s per Opus listener | 30–33 MiB total | measured on production (5.5) |

Memory above two broadcasts and the Opus footprint are not measured (T9). Because browsers synthesize locally, browser listeners cost almost nothing; only the stream path scales with the number of distinct live scenes. What breaks first when scaling: the single-thread broadcast loop and the in-memory broadcast registry (needs sticky routing per `sceneId:seed`), then SQLite write contention on saves.

## 13. Testing

**Engine unit tests (`bun test`, run in CI):**
- `dsp/math.ts`: `exp2`, `log2`, `sin`, `cos`, `tanh` approximations within their stated error bounds over the full input range.
- `Rng`: same seed → same 1e6 outputs; sub-seeds independent.
- Filters: biquad magnitude at 5 frequencies vs analytic ±0.1 dB. Pink slope −3 dB/octave ±0.7 dB over 100 Hz–10 kHz via FFT. Brown −6 dB/oct.
- Minnaert: render a bubble voice for r = 0.5 mm → spectral peak within 2 % of `3.26/r`.
- Modal banks: generated mode frequencies and decay times fall in the 5.3.3 ranges for 1000 seeds; measured decay of one mode within 10 % of τ.
- Thunder: for `r_min = 3430 m` at 20 °C (`c = 343.4`), onset (envelope > −40 dB) falls at `t_flash + 9.99 s ± 1 block`; in `compressed` mode at a quarter of that. Over 200 seeded strikes, duration ranges from under 2 s to at least `0.8·L/c` for channels pointing away; `Σ E_k = 1`; doubling `power` raises level by 6 ± 1 dB (power applied once); level falls monotonically with distance.
- Thinning: over 1 h of candidates, accepted strikes match `min(60, rate·g(i))` within 4σ; raising `thunder.rate` only adds strikes (the accepted set at the lower rate is a subset).
- Rain: close-drop voice count over 60 s within Poisson 3σ of `λ_c`; `λ_c ≤ 94/s`.
- Wetness: canopy `w` stays in [0, 1]; asphalt starts at `0.7·target`.
- Safety: no NaN or denormals over 10 min at random parameter sweeps; peak ≤ −0.5 dBFS after the limiter; `render` allocates nothing (check with `process.memoryUsage()` delta and a `Float32Array` identity test).
- Loudness: every preset renders to RMS within [−26, −16] dBFS (the floor is −28 dB for presets with `rain.distance > 0.7`, whose far-rain level falls by design, 5.3.1); the default rain-only scene within −22 ± 2 dBFS.

**Deterministic render snapshots.** `bun run render <preset> --seed N --sec 10 --out x.wav` (the same CLI used for listening). CI keeps a golden SHA-256 of the 16-bit output per preset on Bun, plus **spectral stats** (RMS, 1/3-octave band energies, crest factor, event times) in a JSON that tolerates ±0.5 dB. A change that is intended updates the goldens in the same PR with the listening notes.

**Cross-engine parity.** A Playwright test loads the engine in headless Chromium, renders the same 10 s, and compares the stats JSON and event schedule with Bun's: event times equal within 1 sample, band energies within ±0.5 dB.

**Director tests.** Pure function: same input → same chunk; chunk A+B equals chunk AB cut at the boundary (stateless property); `passing` with `loop` at t = 3 h needs no earlier chunk; candidate count for 1 h matches the maximum rate within 4σ; the chunk is independent of every slider outside the slice; Remote and Local chunks are deep-equal for 1000 random inputs; rendering 10 s from a Remote chunk and from a Local chunk gives identical output.

**Server tests.** Route tests with `app.request`; SSRF validator table of blocked and allowed hosts, including decimal, octal and hex forms, `0.0.0.0`, `::ffff:` mapped addresses, multicast and `192.0.0.0/24`, and a rebinding stub that answers public then private (the connection must use the first validated address); cookie seal/open round trip and tamper rejection; the three structured-output modes against mocked endpoints; rate-limit buckets; broadcast lifecycle with a fake clock (idle stop, cap 503, subscriber dropped at 8 s of backlog, `t` start position); stream decodes with `ffmpeg -v error -i - -f null` in CI. Format selection: no `f` gives `audio/mpeg`, `f=opus` gives `audio/ogg; codecs=opus`, an unknown `f` gives 400, `f=opus` with `STREAM_OPUS=0` gives 406, and `/stream/:id.mp3` equals `f=mp3`. Opus: the Ogg muxer against a known page (headers, granule positions, CRC-32 0x04C11DB7) and `opusinfo` or `ffprobe` on a captured response; a late joiner's response starts with `OpusHead` and `OpusTags` and decodes from the first page; the Opus encoder starts with the first Opus listener and is freed 30 s after the last one (fake clock); the Opus stream decodes clean in ffmpeg for 10 minutes. Origin check: a state-changing request with a foreign `Origin` gets 403.

**Web tests.** Vitest for store and persistence migrations; Playwright smoke: load, tap Play, assert the worklet reports blocks; open `/s/:id`; screenshot of the WebGL stage at fixed time and seed with software GL, tolerance 3 % pixel diff (shaders change deliberately, so this is a tripwire, not a gate). An instrumented test fires a strike and checks that the flash precedes the first thunder sample by the expected delay ± 20 ms.

**Listening checklist (manual, per release, headphones and phone speaker):**
1. Default scene for 5 minutes: no loop, pumping, or fatiguing top end.
2. Intensity sweep 0 → 1 → 0 over 20 s: smooth, no steps or zipper noise.
3. Each surface solo at three intensities: identifiable, not a hiss.
4. Thunder at 0.5, 1.5, 3, 12, 30 km: close sounds like a crack then roll, far like a low roll with no click. The delay is audible and matches the flash. Long rolls appear for far strikes. `compressed` mode arrives four times sooner.
5. Environments: indoors loses the highs and still has a window layer, car is muffled, tent has canvas thump.
6. Distance sweep: lowpass moves, no pitch artifacts.
7. Parameter edits during a thunder tail: no click.
8. Sleep timer fade (client gain) ends in silence.
9. Mobile: iOS Safari, Android Chrome: start, lock screen, stream fallback.
10. Server stream vs browser for the same scene: same character.
11. **Blind A/B, Opus vs MP3 on rendered rain.** Render 60 s of rain with thunder through `bun run render` to WAV, encode it with Opus at 64, 80 and 96 kbps and MP3 at 128 and 160 kbps (the encoders from 8.4, or `ffmpeg` with `libopus` and `libmp3lame`), and listen blind on headphones and a phone speaker, with a spectrogram check of the rain hiss above 10 kHz. Opus at 80 kbps must not be audibly worse than MP3 at 128 kbps. If it is, raise the Opus bitrate to 96 kbps, and if it still is, the Opus tier is dropped. If MP3 at 128 kbps sounds swishy, the MP3 rate goes to 160 kbps.
12. **Real iPhone, lock screen.** On a physical iPhone, play the MP3 stream in Safari, lock the screen, and check that playback continues and that the lock-screen controls work (J10b). Repeat with the Opus stream on iOS 18.4 or later, and check that an older iOS gets MP3 (J10c, T13).

### 13.1 Load test (J12, 2026-12-18)

Run against production (Cloudflare in front, one app container limited to 1 CPU and 256 MiB) with `tools/load-test.ts`, from the laptop and from the Dokploy host as a second source IP, because one IP may hold only 4 listeners. Raw results are not committed; the numbers are recorded here.

| Measure | Result |
|---|---|
| Page and API traffic | 5 request classes at about 300 requests/min in total (page, `/healthz`, presets, scene read, share page, timeline), 5xx 0, unexpected 429 0, network errors 0 |
| Latency, all classes | p50 29–36 ms, p95 107–119 ms, p99 123–324 ms (laptop to Cloudflare to Dublin) |
| Streams | 8 broadcasts open at once (6 MP3, 2 Opus), all real-time: MP3 15,980–16,027 B/s against 16,000, Opus 10,350–10,390 B/s against 10,000 |
| Capacity | With 8 of 8 renders busy the 9th broadcast got `503 at_capacity` with `Retry-After: 30`; `/healthz` stayed 200 throughout (max 120 ms) |
| Rate limits | Scene save bucket (20/hour/IP) returned 429 with `Retry-After`; the 4-listener and 10-connections/minute per-IP caps clamped the tool from the laptop |
| Container with 8 streams | CPU mean 38%, p95 44%, peak 67% of one core; memory 51 MiB idle, 65 MiB peak, of 256 MiB |

Not run: the 500 requests/second timeline burst. Production sits behind Cloudflare with one shared core, so a burst would test the CDN's patience, not the server; the tool supports it against a local container (`--spoof-ips`, `--burst-rps`).

## 14. Alternatives, rollout and rollback

### 14.1 Alternatives considered

| Decision | Chosen | Alternatives | Reason |
|---|---|---|---|
| Sound source | Procedural DSP | Samples; neural audio | Project decision. No licensing, infinite non-repeating, tiny payload. |
| Engine location | One shared TS package in worklet and Bun | Web-only engine + server FFmpeg/sox; Rust/WASM engine | One implementation to tune. WASM would be faster but doubles the toolchain; revisit only if mobile CPU is a problem. |
| Director | Pure shared function, candidate events thinned by the engine, one HTTP endpoint | Slider-dependent chunks with cache keys; WebSocket/SSE push; client only | 7.3 |
| Visuals | Raw WebGL2 shaders | three.js; CSS/canvas 2D | The effect is two full-screen passes; three.js adds ~150 KB gzip for nothing. |
| State | zustand | Redux; signals | Small, no provider tree. |
| Server runtime | Bun + Hono | Node + Fastify; Deno | Project decision; `bun:sqlite` and the single-file bundle remove dependencies. |
| Stream codec | MP3 for every client, plus an optional Ogg Opus format | Opus only; AAC or HLS; xHE-AAC; LC3 | 8.4 |
| MP3 encoder | WASM LAME | ffmpeg; lamejs | 8.4 |
| Opus encoder and container | `@evan/opus` (WASM fallback on alpine), in-house Ogg muxer | `opusscript`; ffmpeg subprocess; WebM Opus | 8.4 |
| LLM default | Free OpenRouter models in a configurable fallback list | One fixed model; paid models | 9.5 |
| LLM key store | Sealed cookie, server proxy | DB; localStorage; browser-direct calls | 9.2 |
| Persistence | SQLite file on a named volume | Postgres on Dokploy | No second service to run or pay for. |
| Backup | Dokploy volume backup | In-process `VACUUM INTO` snapshots as well | One mechanism to operate and restore. |

### 14.2 Rollout and rollback

- Rollout is Dokploy build-on-push, with stop-first updates (12.3). The app runs migrations at boot. Migrations are additive in the POC (new tables or nullable columns only), so the previous image can run against the new DB.
- Rollback: Dokploy's own rollback feature needs a registry and none is configured, so rollback means redeploying the previous commit from the deployments list or reverting on `master`. The swarm `FailureAction: rollback` restarts the previous service spec, and the Dokploy build reuses the image tag `<appName>:latest` (no registry, so no digest is pinned). A failed update therefore ends in `rollback_completed` (verified on the host with a throwaway service that used distinct tags) but a rollback of the real app runs the same new image again. Treat a failed deploy as needing a revert on `master`. If a migration was not additive, restore the latest volume backup (section 6).
- The scene schema has `v`; a new version must keep `upgradeScene` for all old ones, so saved links keep working across releases. Presets are versioned in code and can change sound without breaking a link (a link stores the full scene, not a preset id). A change to director output bumps `DIRECTOR_VERSION` (7.4).
- Kill switches by env: `MAX_RENDERS=0` disables streaming, `STREAM_OPUS=0` disables only the Opus format (clients fall back to MP3), and unsetting `OPENROUTER_API_KEY` disables the free fallback for NL (users with their own connection still work). The web app works with neither.

## 15. Build plan

Each job is sized for one coding job (about a day or less of agent work, reviewable in one PR) and lists its acceptance criteria. The plan deploys early and often: J0 ends with a hello-world container running on Dokploy over HTTPS, and every milestone below is redeployed (push to `master`). The order puts the first impressive demo (sound plus rain on glass) before thunder and the server features.

| Milestone | Jobs | Live after the redeploy |
|---|---|---|
| M1 | J0 | Hello-world page and `/healthz` on `https://hold-please.madpin.dev`, volume mounted |
| M2 | J1, J2, J3a, J5 | The player on three surfaces (water, plants, asphalt): controls, presets, persistence, volume and sleep |
| M3 | J8a | Rain on glass over the backdrop, glass beads from audible drops |
| M4 | J4a, J4b, J8b | Thunder and lightning in sync, bloom, quality tiers |
| M5 | J3b, J4c | Full engine: all surfaces, wind, reverb, environments |
| M6 | J6a, J7a, J7b, J6b | Storm evolution, save and share links, My mixes, remote timeline |
| M7 | J9a, J9b, J9c | Natural-language scenes with OpenRouter and custom endpoints |
| M8 | J10a, J10b, J10c, J11 | MP3 streaming, background play, the optional Opus stream, verified backups |
| M9 | J12 | Hardening and load test |
| Later | J13 | Alexa skill |

![hp-roadmap](images/hp-roadmap.svg)
*Figure 11. Jobs and dependencies, grouped by milestone*

> [!note]- Mermaid source for hp-roadmap ([SVG](images/hp-roadmap.svg))
> ```text
> flowchart TB
>   j0["J0 scaffold, CI,<br/>hello-world deploy"]
>   j1["J1 engine core<br/>bed, patter"]
>   j2["J2 scene package"]
>   j3a["J3a surfaces I<br/>water, plants, asphalt<br/>listening gate"]
>   j5["J5 web player MVP<br/>deployed"]
>   j8a["J8a glass + backdrop"]
>   j4a["J4a thunder"]
>   j4b["J4b local lightning<br/>scheduler"]
>   j8b["J8b lightning sync,<br/>bloom, tiers"]
>   j3b["J3b surfaces II<br/>modal banks, gutter"]
>   j4c["J4c wind, reverb,<br/>environments"]
>   j6a["J6a storm profiles"]
>   j7a["J7a server, scenes"]
>   j7b["J7b share UI,<br/>My mixes"]
>   j6b["J6b RemoteTimeline"]
>   j9a["J9a OAuth + cookie"]
>   j9b["J9b custom endpoints,<br/>SSRF"]
>   j9c["J9c NL route, PromptBar"]
>   j10a["J10a broadcast +<br/>MP3 encoder"]
>   j10b["J10b background play,<br/>measurement"]
>   j10c["J10c Opus tier,<br/>optional"]
>   j11["J11 backup + deploy checks"]
>   j12["J12 hardening, load test"]
>   j13["J13 Alexa skill, later"]
>   j0 --> j1
>   j0 --> j2
>   j1 --> j3a --> j5
>   j2 --> j5
>   j2 --> j3a
>   j5 --> j8a
>   j1 --> j4a
>   j2 --> j4a
>   j4a --> j4b
>   j5 --> j4b
>   j8a --> j8b
>   j4b --> j8b
>   j3a --> j3b
>   j3b --> j4c
>   j4a --> j4c
>   j4b --> j6a
>   j4c --> j6a
>   j0 --> j7a
>   j2 --> j7a
>   j7a --> j7b
>   j5 --> j7b
>   j6a --> j6b
>   j7a --> j6b
>   j7a --> j9a
>   j9a --> j9b --> j9c
>   j7a --> j10a
>   j6a --> j10a
>   j4c --> j10a
>   j10a --> j10b
>   j10a --> j10c
>   j10b --> j10c
>   j7b --> j10b
>   j7a --> j11
>   j9c --> j12
>   j10b --> j12
>   j10c --> j12
>   j11 --> j12 --> j13
>   classDef snd fill:#e8f0fb,stroke:#2557a7
>   classDef prod fill:#e6f4ea,stroke:#2f855a
>   classDef ship fill:#fff8e1,stroke:#b7791f
>   classDef later fill:#f5f7fa,stroke:#7b8794,stroke-dasharray: 4 3
>   class j1,j3a,j3b,j4a,j4b,j4c snd
>   class j2,j5,j6a,j6b,j7a,j7b,j8a,j8b,j9a,j9b,j9c,j10a,j10b,j10c prod
>   class j0,j11,j12 ship
>   class j13 later
> ```


| Job | Scope | Depends on | Acceptance criteria |
|---|---|---|---|
| **J0** Scaffold, CI, hello-world deploy | Bun workspaces, tsconfig references, Biome, `bun test` and typecheck in GitHub Actions, empty packages with exports, `README` with commands. `apps/server`: Hono serving a placeholder page and `/healthz`. The Dockerfile from 12.1 and the Dokploy application (GitHub source `madpin/hold-please`, domain `hold-please.madpin.dev`, HTTPS, volume `hp-data`, stop-first update, auto deploy) | – | `bun install && bun run typecheck && bun test` green in CI. Lint rules: `engine` may only `import type` from `scene` and imports no DOM, zod, or `Math.sin/cos/exp/log/pow/tanh`; `web` cannot import `server`. `https://hold-please.madpin.dev/healthz` answers 200 from the Dokploy deployment, with a valid certificate. A push to `master` redeploys. A marker file in `/data` survives a redeploy. |
| **J1** Engine core: bed + patter | `dsp/math.ts` (exp2, log2, pow, sin, cos, tanh), `Rng`, noise, biquad, shot noise, `Engine` skeleton with `render`, scene smoothing, master chain (tone, soft limiter), WAV writer, `bun run render` CLI, benchmark script | J0 | Approximation error bounds; pink slope test; deterministic hash test; no allocation in `render`; renders 60 s of the default bed + patter at 44.1/48 kHz; benchmark prints × real time (target ≥ 100× for this subset) |
| **J2** Scene package | zod schema from `PARAMS` (with an `available` flag per parameter), clamp, defaults, canonical JSON + sha256, `upgradeScene`, presets (9), unit display helpers | J0 | Table-driven tests over every `PARAMS` entry; fuzz: random JSON never throws and always returns a valid scene; presets all validate; snapshot of canonical hash |
| **J3a** Surfaces I: close drops, water, plants, asphalt | Marshall–Palmer sampler, close-drop scheduler, voice pool with tier caps, water/plants/asphalt voices, canopy and asphalt wetness, effective weights with the `Σw = 0` ground voice, patter coloring from the surface mix, `glassHit` events, gain-staging trims (5.3.6) | J1 | Minnaert peak test; per-surface spectral centroid ranges; voice count within Poisson 3σ of `λ_c`; wetness tests; `render --solo <surface>` WAVs; benchmark ≥ 40× real time for the default scene. **Listening gate:** the owner listens to the default scene for 5 minutes and to each of the three surfaces at three intensities on headphones and a phone speaker, and records "synthetic / acceptable" for each. Anything marked synthetic gets one tuning pass (constants changed, before and after noted in the PR) before J5 starts. |
| **J5** Web player MVP | Vite + React, `EngineHost` + worklet, glass panel generated from `PARAMS` showing only available controls (rain, the three surfaces, tone), transport with volume and sleep timer (GainNode), presets that use only available features, localStorage persistence, startup benchmark and manual quality setting, CSS gradient background | J2, J3a | Plays on desktop Chrome/Firefox/Safari and iOS/Android after a tap; sliders change sound without clicks; reload restores the scene; keyboard operable; Lighthouse accessibility ≥ 95; `navigator.audioSession` locked-screen behavior recorded for Q3. **Mid-range Android benchmark:** on the phone chosen in Q9, the worst-case benchmark scene runs at ≥ 4× real time (under 25 % of the block budget), the default scene plays 10 minutes without dropouts, and the tier thresholds in 10.2 are set from the measured numbers. Deployed (M2). |
| **J8a** Glass and backdrop | WebGL2 renderer, backdrop pass (palette, bokeh, fog, listener variants), glass pass (beads, running drops, trails, refraction), composite without bloom (vignette, tone map, procedural dither), `VisualClock`, beads spawned from `glassHit` events, CSS fallback when WebGL2 is missing | J5 | 60 fps at full resolution on an M-series laptop; screenshot tripwires across `timeOfDay`; every `glassHit` event produces a bead within one frame; WebGL2 missing falls back to the CSS tier. Deployed (M3). |
| **J4a** Thunder voice | `strike.ts` (thinning acceptance, strike resolution, `effectiveThunderRate`), `ThunderPlan` (orientation, polyline, branches, energies, arrivals), crack and rumble, thunder bus lowpass, voice cap, `delayMode`, `lightning` engine events, `render --thunder <km>` | J1, J2 | Onset at `r_min/c` (9.99 s for 3430 m at 20 °C, ± 1 block); compressed delay is a quarter; duration spread over 200 strikes from under 2 s to ≥ 0.8·L/c; `Σ E_k = 1`; power applied once (+6 ± 1 dB for double); level monotonic in distance; thinning monotonic in rate. **Listening gate:** thunder at 0.5, 1.5, 3, 12 and 30 km recorded as acceptable or tuned. |
| **J4b** Local lightning scheduler | `director()` core in `packages/scene`: `noise1d`, 60 s bins, quantization, `DIRECTOR_VERSION`, lightning candidate process at the maximum rate; `LocalTimeline`; chunk prefetch; engine consumes chunks; Thunder tab (rates, delay mode, effective rate, Preview strike). `m = 1` until J6a | J4a, J5 | Same seed gives the same candidates; chunk A+B equals chunk AB; candidates over 1 h within 4σ of the maximum rate; accepted rate matches `rate·g(i)`; `thunder.rate = 0` yields none; moving a thunder slider triggers no timeline load; Preview strike shows the correct delay. Deployed (M4, with J8b). |
| **J8b** Lightning, bloom, quality tiers | Flash envelope and bolt from `lightning` events, bloom, flash limiter, reduced-motion handling, `quality.ts` auto-stepping, Visuals off/calm/full | J8a, J4b | Flash precedes thunder by the resolved delay ± 20 ms (instrumented test using J4a thunder and J4b events); never more than 3 flashes/s; at least 45 fps on the mid-range phone at tier 1; tier auto-step works; reduced motion gives 30 % flash and no bolt. Deployed (M4). |
| **J3b** Surfaces II: modal banks, gutter | Shared modal banks for window, metal, canvas, umbrella and wood with the 5.3.3 mode tables, rivulet layer, gutter delay line | J3a | Mode frequency and τ distributions per 5.3.3 over 1000 seeds; per-surface spectral signature tests; bank cost independent of drop rate (benchmark); listening checklist item 3 for the five surfaces; benchmark ≥ 30× real time for the full scene |
| **J4c** Wind, reverb, environments | Wind with gust input and Q mapping, 8-line FDN reverb, the six spaces, listener environments with floors and multipliers, thunder filtering per environment | J3b, J4a | Environment magnitude responses match the 5.4 table ±1 dB; default `indoors` plays the window layer (≥ −40 dBFS contribution); reverb RT60 within 15 % of the table; all presets inside the loudness window. Deployed (M5). |
| **J6a** Storm profiles | Curves `m`, `wobble`, `gust`, `tdist`, `cloud` in the director; the four evolution modes in closed form; gust candidates; engine applies curves and cross-fades them; Storm tab with mini timeline | J4b, J4c | Director property tests (7.2): stateless, `passing` + `loop` at t = 3 h without history, `random` cells; evolution modes audibly differ in the checklist; editing `evolution` or `arcMin` refetches after the 400 ms debounce and swaps without a click |
| **J7a** Server, SQLite, scenes | Hono app, migrations, `healthz`, `presets`, `POST /api/scenes`, `GET /api/scenes/:id`, rate limits, body limits, static serving, `/s/:id` OG injection, retention job, boot `integrity_check` | J0, J2 | Route tests; dedupe returns the same id; limits return 429 with `Retry-After`; immutable cache headers; corrupt DB refuses to serve; oversize scene gets 413 |
| **J7b** Share UI and My mixes | Save button, share sheet, `/s/:id` route with "Tap to play", My mixes sheet (rename and remove local only) | J7a, J5 | Save/load/share round trip across two browsers; rename and remove change only the local list; the server scene stays reachable; killing the server mid-playback keeps audio going |
| **J6b** RemoteTimeline | `POST /api/director/timeline`, LRU, `409 director_version`, `RemoteTimeline` with 2 s timeout and local fallback | J6a, J7a | Remote and Local chunks deep-equal for 1000 random inputs; switching Remote ↔ Local during playback yields bit-identical rendered output; the 409 path falls back to local; server killed mid-playback keeps going. Deployed (M6). |
| **J9a** OpenRouter OAuth and cookie | Cookie seal/open, `SECRET` handling, PKCE exchange, `status` and `DELETE` endpoints, connect UI and callback page | J7a, J5 | Tamper tests; cookie attributes; mocked OpenRouter exchange; key never in a response body or log (redaction test) |
| **J9b** Custom endpoints and SSRF | `POST /api/llm/connect`, address and host-form validation, DNS pinning, per-call revalidation, response and time caps | J9a | SSRF table tests including numeric forms, `::ffff:`, `0.0.0.0`, multicast, `192.0.0.0/24`; rebinding stub test; T10 resolved (Bun `lookup`) or the IP-fetch fallback implemented |
| **J9c** NL route and PromptBar | LLM output schema generated from `PARAMS` (all fields required), prompt builder, capability ladder and tolerant parser, merge and clamp, repair retry, the OpenRouter request options of 9.5 (`LLM_MODELS` as `models`, `require_parameters`, `reasoning`, `max_tokens`, response healing), fallback key budget (`LLM_FALLBACK_DAILY`, per-minute bucket), free-model privacy notice, `/api/nl`, PromptBar and preview card | J9b, J2 | Mocked endpoints for json_schema, json_object and prompt-only; schema accepted by a strict validator; invalid output is clamped or `422`; manual run with a real OpenRouter key; the feature hides cleanly with no key. **Model eval:** about 20 prompts through the real zod schema (`strict: true`, `require_parameters: true`) against every model in `LLM_MODELS`; the list is ordered by schema-valid rate, then p50 latency; the numbers are written into 9.5, and T19–T22 are resolved or restated. Deployed (M7). |
| **J10a** Broadcast and MP3 encoder | Broadcast registry, engine on Bun at 48 kHz, director in process, WASM MP3 encoder, `/stream/:id` with `f` (default `mp3`; `/stream/:id.mp3` alias), `t` and `sleepMin`, caps, 8 s backlog limit, idle stop | J7a, J6a, J4c | Stream decodes clean in ffmpeg for 10 minutes; two listeners share one render; cap returns 503; slow client dropped at 8 s of backlog; a new broadcast starts at `t`; event schedule equals the local engine's; an unknown `f` gets 400 |
| **J10b** Background play and measurement | "Play in background" (save, stream with `t`, MediaSession), 503 handling, CPU and RAM measurement on the Dokploy host | J10a, J7b | The handoff continues within 1 s of the local timeline position; iOS lock-screen behavior recorded; measured numbers replace the estimates in 5.5, 8.3 and 12.4 and `MAX_RENDERS` is set from them |
| **J10c** Opus tier (optional) | `OpusEncoder` interface with `@evan/opus` (WASM on alpine) and `opusscript` as fallback, Ogg muxer in `apps/server/src/ogg.ts`, per-subscriber muxing, encoder started and freed with the Opus listeners, `f=opus` and `STREAM_OPUS`, format choice in `streamPlayer.ts` (10.2), image-size check, CPU measurement on the Dokploy host | J10a, J10b | Opus stream decodes clean in ffmpeg and `opusinfo` for 10 minutes; muxer unit tests pass; the encoder runs only while it has listeners; MP3 listeners are unaffected. **Blind A/B** (listening checklist 11): Opus at the chosen bitrate is not audibly worse than MP3 at 128 kbps on rendered rain, or the tier is dropped. **Real iPhone** (checklist 12): result for Ogg Opus on iOS 18.4 or later recorded (T13), and iOS keeps using MP3 unless it passed. Cast default receiver result recorded (T14). Float32 input resolved (T15). Measured Opus CPU on the host replaces the 1–2.5 % estimate (T16), image size delta recorded, and the decision on inlining the WASM files noted. Deployed (M8). |
| **J11** Backup and deploy checks | Dokploy volume backup to S3, restore drill, rollback test, update-order verification | J7a | A backup restores into a fresh container and serves the old scenes; a redeploy never runs two containers at once; rollback to the previous commit works. Deployed (M8). |
| **J12** Hardening | CSP, headers, load test (k6 or `bombardier`: 500 rps timeline, 20 listeners on 2 broadcasts, some on Opus), log redaction, error pages, dependency audit | J9c, J10b, J10c, J11 | No CSP violations in the console; load test numbers recorded in this document; a failed OpenRouter call never leaks the key into logs |
| **J13** Alexa skill (later) | `/alexa` endpoint, interaction model, AudioPlayer handling, device test | J12 | Plays on a real Echo for 30 minutes without a gap longer than 2 s, or the decision is recorded to build episode files |

Parallelism: J1 and J2 run in parallel after J0. The server track (J7a, then J9a) only needs J0 and J2 and can run alongside J3b and J4c.

## 16. Risks and open questions

### 16.1 Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Procedural rain sounds synthetic. This is the biggest product risk | Medium | High | The J3a listening gate blocks the player job until the three first surfaces are accepted or tuned. Most of the realism comes from the layered bed + patter + surface mix, wetness state and slow variation, not individual drops. Iteration time goes here before visuals. |
| Mobile CPU in the worklet | Medium | High | Quality tiers, voice caps, shared modal banks, startup benchmark plus manual quality, mid-range Android benchmark in J5. |
| iOS background audio with Web Audio | High | Medium | Stream fallback with a media element and MediaSession (subject to the stream cap). |
| Stream cap blocks background play for a third distinct scene | Medium | Medium | Presets share broadcasts; the UI stays on local audio and says why; `MAX_RENDERS` is raised after J10b measurements (Q8). |
| Alexa rejects endless MP3 or needs HLS | Medium | Medium | Episode files from the same engine; deferred to J13. |
| "OK Google" has no direct path | High | Medium | 8.7. Cast and Android App Actions as substitutes. |
| `wasm-media-encoders` unmaintained | Low | Low | Interface wrapper; lamejs drop-in. |
| Opus misbehaves where it is least tested: iOS 18.4+ lock screen, Cast, endless Ogg in Firefox on Linux | Medium | Low | Opus is optional and off for iOS and Cast until tested (10.2); every client has MP3. `STREAM_OPUS=0` removes it (T13, T14, T18). |
| `@evan/opus` is low on activity, and its native binary does not load on musl | Medium | Low | The package falls back to WASM (about 100× real time); `opusscript` sits behind the same interface. |
| Free models change, rate-limit or log prompts | High | Medium | Configurable fallback list, shared fallback cap held under the daily limit, the user's own key as the main path, UI notice, eval re-run when ids change (9.5, Q4). |
| Bun and V8 float differences | Low | Low | Own math approximations; parity tests on events (1 sample) and band energy, not hashes. |
| SSRF through user endpoints | Medium | High | 9.3: full address blocklist, host-form checks, pinned connection, per-call validation, default off for private hosts. |
| Torn copy in a volume backup | Low | Medium | Rollback-journal database, commits last milliseconds, integrity check at boot and restore, daily history (T12). |
| WebGL shader cost on weak GPUs | Medium | Medium | Tiers, CSS fallback. |
| OpenRouter changes OAuth or `auth/keys` | Low | Medium | Pinned to documented behavior; one module; status endpoint shows failures. |

### 16.2 Open questions

1. **Q1 Alexa and endless MP3.** Does Alexa's AudioPlayer play a never-ending chunked MP3 with no `Content-Length`? Needs a device test (J13). The docs list MP3 and HLS as supported formats but say nothing about live streams that could be found.
2. **Q2 Google path.** After the Conversational Actions sunset, which route to pursue: Cast button, Android app with App Actions, or none. Media Actions eligibility and wrapper-PWA eligibility are unverified (T7).
3. **Q3 iOS locked playback.** Whether `navigator.audioSession.type = "playback"` keeps Web Audio alive on a locked iPhone. Tested in J5; the stream path is the fallback either way.
4. **Q4 Free-model churn.** The default list in 9.5 is a snapshot of free models from 2026-12-17, and free ids appear and disappear within weeks. Options: edit `LLM_MODELS` by hand when a model disappears, or refresh the list at start-up from `/api/v1/models` (price 0, `structured_outputs`) and re-run the eval. Decide after the J9c eval shows how often entries vanish.
5. **Q5 Tuning constants.** Bubble probability by drop size, `λ_c`, patter rate, the level curves and the gain-staging table (5.3.6) are first guesses informed by the papers and need ears. One tuning pass follows J3a, and thunder gets one after J4a.
6. **Q6 Licence.** Which licence the repo gets, and whether it goes public (it is private for now). LAME's LGPL via the WASM encoder matters only on distribution (T5).
7. **Q7 Shared stream IPs.** Per-IP stream limits against Alexa's shared egress; decide caps when J13 starts.
8. **Q8 Stream cap policy.** With the default of 2 concurrent broadcasts, a third distinct scene cannot start lock-screen background play, and a handoff that joins someone else's broadcast of the same scene lands at that broadcast's arc position. Accept this for the POC, or raise `MAX_RENDERS` after measurement, or build episode files earlier.
9. **Q9 Android test device.** Which mid-range Android phone is the J5 benchmark target.

Closed by the design in this version: the name is hold-please and the domain `hold-please.madpin.dev`; the default LLM is a configurable list of free OpenRouter models (9.5); MP3 is the stream for every client with an optional Opus format (8.4); the remote director endpoint stays in the POC; worklet load detection is a startup benchmark plus a manual quality setting; custom endpoints use pinned HTTPS connections (9.3, T10).

### 16.3 TODO list

| Id | Item | Where |
|---|---|---|
| T1 | Confirm the source of the terminal-velocity fit `9.65 − 10.3·exp(−0.6·D)` (Atlas et al. 1973 is the likely one) or replace it with Gunn–Kinzer data | 5.3.3 |
| T2 | Measure the engine worklet bundle size (estimate 40 KB gzip) | 10.1 |
| T3 | Measure the web `dist` size (expected 1–2 MB) | 12.1 |
| T4 | Make a static brand card for `og:image` | 8.2 |
| T5 | Check licensing obligations of embedding LAME (LGPL) if the repo or image is distributed | 8.4 |
| T6 | Read the Alexa long-form audio certification policy and the exact built-in intents required | 8.6 |
| T7 | Verify App Actions eligibility for a TWA/PWA wrapper, and Media Actions eligibility for a non-partner | 8.7 |
| T8 | Add the exact Shadertoy URL for the "Heartfelt" technique (the site returned 403 to the fetch used while writing) | 10.4, 17 |
| T9 | Measure Linux RSS and CPU under load with live broadcasts | 12.4 |
| T10 | Bun 1.4.2 honors pinned `lookup` in `node:https.request`. The local TLS test checks the destination, SNI, Host header, certificate identity and resolver call count. | 9.3 |
| T11 | Answered: the Dokploy application's `updateConfigSwarm` takes `Order: stop-first`, `FailureAction: rollback`, `Parallelism: 1`, `Delay: 0`, `Monitor: 45s` (longer than three failed 10 s health probes, so a task that turns unhealthy inside the window still triggers the rollback). `docker service inspect` on the host confirms it. | 12.3 |
| T12 | Answered: with `turnOff=false` Dokploy volume backups copy the live volume as a tar to S3 and the application stays up. The restore drill passed. | 6, 12.3, 16.1 |
| T13 | Test on a real iPhone (iOS 18.4 or later) whether a live Ogg Opus `<audio>` stream keeps playing with the screen locked and shows MediaSession controls. Until then iOS uses MP3 | 8.3, 10.2, J10c |
| T14 | Test whether the Cast default receiver plays an endless Ogg Opus stream. Until then casting uses MP3 | 8.4, J10c |
| T15 | Check whether `@evan/opus` accepts Float32 input. Only Int16 was tested, so the server converts to Int16 | 8.3, 8.4 |
| T16 | Measure render, MP3 and Opus encode CPU on the Dokploy VPS. The Opus figure (1 %) is from a Mac and the VPS figure (2.5 %) is assumed | 5.5, 8.3, 12.4 |
| T17 | Find Alexa's MP3 sample-rate and redirect rules (the stream renders at 48 kHz); add a 44.1 kHz resampler to the MP3 path if 48 kHz is refused | 8.3, 8.6 |
| T18 | Check whether Firefox on Linux truncates a live Ogg Opus stream after 12 h 35 min (Firefox bug 1810378); if so, end Opus responses at 12 h and reconnect in the client | 8.4 |
| T19 | Check per model that `reasoning` effort low is honoured and that the model stays routable with `require_parameters: true` | 9.5, J9c |
| T20 | Check that the `models` array accepts four entries (no length cap below that) | 9.5, J9c |
| T21 | Check whether Gemma's endpoint accepts `json_schema` or only `json_object` | 9.5, J9c |
| T22 | Check whether free-model routing needs the key owner's OpenRouter privacy setting for free models, and whether the Gemma free endpoint trains on data | 9.5, J9c |

## 17. References

Checked on 2026-12-15 unless noted; the OpenRouter attribution and structured-output pages were re-checked on 2026-12-17. The codec sources and npm metadata were read in December 2026, and the OpenRouter free-model list was snapshotted on 2026-12-17.

- OpenRouter OAuth PKCE: https://openrouter.ai/docs/guides/overview/auth/oauth (auth URL params, `POST /api/v1/auth/keys` body, code single use and 10 minute expiry, `limit`/`expiration`/`state`, the "never persist in browser storage or JS-readable cookies" guidance)
- OpenRouter structured outputs: https://openrouter.ai/docs/features/structured-outputs (`json_schema` with `strict`, `require_parameters` provider preference)
- OpenRouter app attribution headers: https://openrouter.ai/docs/app-attribution (`HTTP-Referer`, `X-OpenRouter-Title`; `X-Title` is legacy)
- Alexa AudioPlayer reference: https://developer.amazon.com/en-US/docs/alexa/custom-skills/audioplayer-interface-reference.html
- Alexa long-form audio and stream URL requirements: https://developer.amazon.com/en-US/docs/alexa/custom-skills/use-long-form-audio.html
- Google Conversational Actions sunset: https://developers.google.com/assistant/ca-sunset
- Google App Actions overview: https://developers.google.com/assistant/app/overview
- Android AppFunctions (experimental): https://developer.android.com/ai/appfunctions
- MDN Remote Playback API: https://developer.mozilla.org/en-US/docs/Web/API/Remote_Playback_API
- MDN AudioSession: https://developer.mozilla.org/en-US/docs/Web/API/AudioSession
- MDN AudioWorkletProcessor.process (fixed 128-frame blocks): https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor/process
- WCAG 2.2, 2.3.1 Three Flashes or Below Threshold: https://www.w3.org/TR/WCAG22/
- Dokploy build types: https://docs.dokploy.com/docs/core/applications/build-type; domains: https://docs.dokploy.com/docs/core/domains; volume backups: https://docs.dokploy.com/docs/core/volume-backups
- Bun HTTP server (`idleTimeout`): https://bun.sh/docs/api/http
- OpenRouter limits (free models): https://openrouter.ai/docs/api-reference/limits ; FAQ: https://openrouter.ai/docs/faq ; free variants and `models` fallback: https://openrouter.ai/docs/guides/routing/model-variants/free ; free router: https://openrouter.ai/docs/guides/routing/routers/free-router ; response healing: https://openrouter.ai/docs/guides/features/plugins/response-healing ; model list: https://openrouter.ai/api/v1/models ; privacy: https://openrouter.ai/docs/guides/privacy/provider-logging
- Artificial Analysis: [GLM-5.3](https://artificialanalysis.ai/models/glm-5-3), [Gemma 4 31B](https://artificialanalysis.ai/models/gemma-4-31b)
- Codecs: Opus comparison https://opus-codec.org/comparison/ ; MDN audio codecs https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Audio_codecs ; MDN containers https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers ; caniuse Opus https://caniuse.com/opus ; WebKit, Safari 18.4 https://webkit.org/blog/16574/webkit-features-in-safari-18-4/ ; Apple HLS authoring specification https://developer.apple.com/streaming/hls-authoring-specification-for-apple-devices.html ; Google Cast supported media https://developers.google.com/cast/docs/media
- npm and source: [`@evan/opus`](https://github.com/evanwashere/opus) 1.0.3 (MIT), [`opusscript`](https://github.com/abalabahaha/opusscript) 0.1.1 (MIT)
- npm: [`wasm-media-encoders`](https://www.npmjs.com/package/wasm-media-encoders) 0.7.0 (MIT, 2024-05), [`@breezystack/lamejs`](https://www.npmjs.com/package/@breezystack/lamejs) 1.2.7 (LGPL-3.0), [`lamejs`](https://www.npmjs.com/package/lamejs) 1.2.1 (LGPL-3.0)
- Alpine `lame` package 3.100: https://pkgs.alpinelinux.org/packages?name=lame
- K. van den Doel, *Physically based models for liquid sounds*, ACM TAP 2005, https://doi.org/10.1145/1101530.1101554 ; ICAD 2004 version used for the formulas: http://repository.gatech.edu/bitstreams/d5d2bbeb-62d6-47fa-960d-8524b5a987ee/download
- Medwin, Kurgan, Nystuen, *Impact and bubble sound from raindrops at normal and oblique incidence*, J. Acoust. Soc. Am. 88(1), 1990, https://doi.org/10.1121/1.399918
- Pumphrey, Elmore, *The entrainment of bubbles by drop impacts*, J. Fluid Mech. 220, 1990, https://doi.org/10.1017/S0022112090003378
- Marshall, Palmer, *The distribution of raindrops with size*, J. Meteorology 5, 1948, https://doi.org/10.1175/1520-0469(1948)005<0165:TDORWS>2.0.CO;2
- "Heartfelt" rain-on-glass shader by Martijn Steinrucken, Shadertoy (technique reference, URL: T8)
- Measurements used in this document: MP3 and Opus encoder timings (the Opus run in an `oven/bun:1-alpine` container as well), bundled server size, idle memory and `oven/bun:1-alpine` size, taken on a development laptop (Apple M-series, Bun 1.4.2 and 1.4.5, December 2026).

