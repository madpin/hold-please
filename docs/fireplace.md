# hold-please: Fireplace scene, technical design

| | |
|---|---|
| Status | Design and as-built record. Not reviewed by the owner before building (decision of 2026-12-19). |
| Extends | [design.md](design.md) (the rain design). Section numbers like "design §5.3" refer to it. |
| Repo state | main at fc8b8f0 and later. Version 1.1.0; the fire layer ships behind `FIRE_ENABLED` (default `0`) |
| Flag | `FIRE_ENABLED` (server env, default `0`) |
| Calibration | Values in the tables are the shipped values, set by measurement with `tools/fire-metrics.ts` and `tools/fire-bench.ts`. They were not set by listening and no field recordings were used (section 11). |

## 1. Summary

hold-please gets a second scene: a procedural fireplace. It is generated, not sampled, like the rain: a deterministic synth in the engine, a director that gives it a life (kindling, roaring, embers, logs added, collapses, a sleep burn-down), and a WebGL2 renderer that draws a lit room with the fire as its light. The fire is also a *layer*: a mix can hold a rain layer, a fire layer, or both ("fire inside, rain on the window"). Save and share links, My mixes, the prompt bar, the MP3/Opus stream and the Alexa skill all cover it.

**The user's request** (2026-12-19): a fireplace with options for distance, intensity, crackle (wet wood or wood humidity), wood vs gas vs coal vs electric, size, and "any other setting possible", with an astonishing UI. The answers added: second scene layered with rain; seven listed types plus "all and more, it should be generated"; wood species and log size; a director lifecycle; chimney draft and wind moaning in the flue; foley (poker, kettle, clock, cat purring); sleep mode; room and outside; fully procedural visuals.

### 1.1 Goals

- A fire layer with 42 parameters (section 3), all with ranges, defaults, units and a meaning in both sound and picture.
- Fire *type* as a point in continuous axes (fuel blend, housing, size, dampness, resin, draft). The seven listed types, plus candle, torch, forge, sauna stove, leaf pile and more, are presets (17 fire presets and 5 combined mixes). A seeded "surprise me" and the prompt bar create new points.
- A multi-layer scene model (scene v2) that leaves every existing rain scene, link, hash and byte of rain audio unchanged.
- One shared master: one environment, one reverb graph per listener, one soft limiter. Rain reaches an indoor listener through the existing window transmission; the fire sits in the room.
- A fire engine that is deterministic and block-size invariant, costs at most one rain engine per stream (rain + fire at most two), and gates off every component the current fire type does not use.
- A director for fire that is a pure function of (slice, time), so a listener can join a long stream mid-run, and a chunk format that does not touch rain chunks or `DIRECTOR_VERSION`.
- A renderer that treats the room as the subject: the fire is the light, and most of the picture is what it lights. Hero type first (wood open hearth with a rain window), then the other types as variations, each gated by a vision critic at 8/10.
- Everything is behind `FIRE_ENABLED` (default `0`). Release 1.1.0 ships with the flag off; enabling it is a server setting.

### 1.2 Non-goals

- Photographs, video or sample-based audio. Everything is procedural; reference recordings are used only to *measure* (section 8).
- More than two layers, or two layers of one type, in this release. The model allows more types later; the caps do not.
- A physical combustion simulation. The audio follows the statistics of crackling noise and the spectrum of turbulent flames; the visuals follow art direction.
- "OK Google". The Alexa vocabulary gets fire preset names but stays behind `ALEXA_ENABLED` and off the critical path.
- Float render targets, photos, or heavy raymarching of the room (section 7.4).
- Changing any rain sound, rain preset, rain hash, or `DIRECTOR_VERSION` (3).

### 1.3 Decisions and rationale

| Decision | Why |
|---|---|
| Expand/contract migration: v1 stays valid everywhere; a rain-only mix is still written, canonicalised and hashed in v1 form; v2 is written only when a fire layer exists | Existing share ids and hashes never change; no destructive DB migration; old links keep working; readers ship before writers |
| Fire is a layer next to a rain layer, with one shared master | The user's main example is fire inside, rain on the window. One reverb and limiter keep the cost down and the mix coherent |
| The rain code path inside `Engine` is not refactored; the fire layer is an optional object summed in behind `if (fire !== null)` | Bit-identical rain output is a hard requirement; the cheapest proof is that the old code runs untouched. Adding `+ 0` would turn `-0` into `+0` and break byte identity, so the sum is guarded, not zeroed |
| Fire type is continuous axes plus a discrete *housing*; presets are named vectors | "All and more, it should be generated". The UI can morph, the LLM can invent, "surprise me" can sample |
| Event times are absolute sample positions from fixed-rate candidate streams that params only *thin* | Same events regardless of block size, and param changes never reshuffle the random sequence (the director uses the same idea) |
| Fire lifecycle is closed-form per cycle (no stateful ODE) | A listener joining mid-run must get the same fire as everyone else without simulating from t=0 |
| Capacity is counted in cost units, not streams | A fire-only or rain+fire broadcast costs a different amount than a rain broadcast |
| The visuals light a room; the flame is not the whole picture | The rain scene scored 5–6/10 for being flat and generic. Depth planes, falloff on surfaces and a small bright focal point are the lesson |

## 2. Multi-scene model

### 2.1 Context

![fp-context](images/fireplace/fp-context.svg)
*Figure 1. Context and architecture with layers*

> [!note]- Mermaid source for fp-context ([SVG](images/fireplace/fp-context.svg))
> ```text
> flowchart TB
>   subgraph Browser
>     ui["UI: scene picker, layer mixer,<br/>fire tabs, prompt bar"]
>     store["Store: scene + layers<br/>composeMix / splitMix"]
>     host["EngineHost + worklet<br/>Engine (mixer)"]
>     vis["Stage: RainGlass, FireScene,<br/>window composite"]
>   end
>   subgraph Server["Server (Bun + Hono)"]
>     api["/api/scenes, /api/config,<br/>/api/director/timeline, /api/nl"]
>     dir["Director: rain chunks (dv 3)<br/>fire chunks (fv 1)"]
>     stream["Stream renderer<br/>cost-weighted capacity"]
>     db[("SQLite scenes<br/>v1 and v2 JSON")]
>     alexa["Alexa (flag)"]
>   end
>   llm(["LLM provider"])
>   ui --> store --> host
>   store --> vis
>   host -- "events 30 Hz" --> vis
>   store <--> api
>   host <-- "timeline chunks" --> dir
>   api --> db
>   api --> llm
>   stream --> dir
>   stream --> db
>   alexa --> stream
>   flag["FIRE_ENABLED"] -.-> api
>   flag -.-> stream
>   flag -.-> alexa
> ```

Browser and server keep the rain split (design §3): the browser synthesises; the server stores scenes, makes director chunks, renders the stream and talks to the LLM. What is new is the *mix*: a scene with layers, understood by every component.

### 2.2 Scene v2 JSON

```json
{
  "v": 2,
  "name": "Cabin in a storm",
  "seed": 1207,
  "shared": {
    "env":    { "listener": "indoors", "space": "auto", "temperature": 4, "reverb": 0.5 },
    "wind":   { "speed": 0.35, "gustiness": 0.5, "direction": 0, "howl": 0.2, "rustle": 0.2 },
    "director": { "evolution": 0.5, "arcMin": 40, "windCoupling": 0.5 },
    "master": { "tone": 0 },
    "visual": { "timeOfDay": 22, "flash": 0.8, "glass": 0.7, "blur": 0.6 }
  },
  "layers": [
    { "type": "rain", "gain": -4, "mute": false, "solo": false,
      "params": { "rain": {}, "surfaces": {}, "thunder": {} } },
    { "type": "fire", "gain": 0, "mute": false, "solo": false,
      "params": { "fire": {}, "fuel": {}, "burn": {}, "stove": {}, "flue": {}, "room": {},
                  "foley": {}, "life": {}, "look": {} } }
  ]
}
```

(Empty objects stand for default-filled groups; the canonical form always writes every key.)

- `shared` holds what both layers hear through: `env` (listener, space, temperature, reverb), `wind`, `director`, `master.tone`, `visual`. Wind is shared because the flue and the room hear the same wind as the rain does. `director` (storm evolution, `windCoupling`) is shared as in the decision log: the rain director is the source of the wind gust curve, so it keeps running for a fire-only mix (its chunks carry the gusts; the lightning candidates are ignored because there is no thunder without a rain layer).
- A layer is `{type, gain, mute, solo, params}`. `gain` is dB, −24..+6, default 0. `mute` and `solo` are booleans (solo: while any layer is soloed, the layers that are not soloed behave as muted). At most one layer per `type` (`rain`, `fire`); the array is sorted by type order (`rain`, `fire`) in canonical form, so two mixes with the same content hash equal.
- Group names are unique across layers and `shared` (rain layer: `rain`, `surfaces`, `thunder`; fire layer: `fire`, `fuel`, `burn`, `stove`, `flue`, `room`, `foley`, `life`, `look`; shared: `env`, `wind`, `director`, `master`, `visual`), so a parameter path `group.key` (`fire.intensity`, `fuel.moisture`, `env.listener`) is unambiguous without naming the layer. `ParameterPath` keeps its meaning.

![fp-scene-v2](images/fireplace/fp-scene-v2.svg)
*Figure 2. Scene v2 data model*

> [!note]- Mermaid source for fp-scene-v2 ([SVG](images/fireplace/fp-scene-v2.svg))
> ```text
> erDiagram
>   MIX ||--|| SHARED : has
>   MIX ||--o{ LAYER : "0..1 per type"
>   MIX { int v "1 or 2" string name uint32 seed }
>   SHARED { group env group wind group director group master group visual }
>   LAYER { string type "rain or fire" float gain "dB" bool mute bool solo }
>   LAYER ||--|| RAIN_PARAMS : "type=rain"
>   LAYER ||--|| FIRE_PARAMS : "type=fire"
>   RAIN_PARAMS { group rain group surfaces group thunder }
>   FIRE_PARAMS { group fire group fuel group burn group stove group flue group room group foley group life group look }
>   MIX ||--|| CANONICAL : "hash"
>   CANONICAL { string form "v1 if rain-only unity, else v2" string sha256 }
> ```

### 2.3 Code layout in `packages/scene`

| File | What it holds | Touched by |
|---|---|---|
| `src/params.ts`, `src/model.ts`, `src/canonical.ts`, `presets/index.ts` | The v1 table, schema, hash and 9 rain presets. **Unchanged** except for the one additive field below | F0a |
| `src/fire/params.ts` | `FIRE_PARAMS`: the 42 fire parameters, same `Parameter` type as `PARAMS` | F0a (frozen) |
| `src/fire/derive.ts`, `src/fire/cost.ts`, `src/fire/index.ts` | Derived quantities (3.5); `FIRE_COST` (cost units of a fire layer, starts at 1.0, F10 sets the measured value); the fire barrel file | F0a (F10 edits the `FIRE_COST` line only) |
| `src/layers.ts` | `LAYER_TYPES` registry: for each type its groups, `MAX_LAYERS`, display name | F0a |
| `src/mix.ts` | `MixSchema` (v2 zod, built from `PARAMS` shared groups + the layer registries), `Mix` type, `liftV1`, `lowerToV1`, `composeMix`, `splitMix`, `clampMix`, `upgradeAnyScene`, `canonicalMixJSON`, `hashMix`, `renderCost` | F0a |
| `src/fire/presets.ts` | `FIRE_PRESETS` (17), `MIX_PRESETS` (5), `listPresets()` | F0a (`listPresets()` returning the rain presets and empty fire lists, ids frozen), F0c (values), F8a (final values) |
| `src/fire/generate.ts` | `generateFire(seed, hint?)`: the seeded "surprise me" | F0c |
| `src/fire/director.ts`, `src/fire/chunk.ts` | `fireDirector()`, `FireTimelineChunk`, `FIRE_DIRECTOR_VERSION` | F0a (types), F2 (function) |

One additive change touches the v1 table. It is invisible to existing scenes, because no existing parameter carries it and the canonical JSON does not include metadata:

`Metadata` gains an optional `level?: "simple" | "advanced"` for the UI disclosure (section 7.2). Existing parameters get no value (read as `advanced`).

### 2.4 Types, lifting and lowering

```ts
type Scene  = z.infer<typeof SceneSchema>;      // v1, unchanged
type Mix    = z.infer<typeof MixSchema>;        // v2
type AnyScene = Scene | Mix;                    // what storage and the wire carry

liftV1(scene: Scene): Mix        // rain layer from rain/surfaces/thunder; shared from env/wind/director/master/visual; gain 0, mute false, solo false
lowerToV1(mix: Mix): Scene | null // null when the mix cannot be written as v1
composeMix(base: Scene, layers: { rain: LayerMeta | null; fire: FireLayer | null }): AnyScene
splitMix(any: AnyScene): { base: Scene; layers: { rain: LayerMeta | null; fire: FireLayer | null } }
```

`lowerToV1` succeeds exactly when the layers are `[rain]` with `gain === 0`, `mute === false` and `solo === false`. Everything else (any fire layer, even muted; a rain layer with a gain, a mute or a solo; no rain layer) stays v2. `lowerToV1(liftV1(s))` deep-equals `s` for every scene (test).

### 2.5 Canonical form, hash, upgrade and clamp

| Operation | Rule |
|---|---|
| `canonicalMixJSON(any)` | Convert with `lowerToV1` when possible and emit **exactly** `canonicalSceneJSON` (so v1 ids and hashes are unchanged). Otherwise default-fill with `MixSchema`, sort layers by type, sort keys recursively, `JSON.stringify` |
| `hashMix(any)` | `sha256Hex(canonicalMixJSON(any))`. A v2 canonical string contains `"v":2`, so it cannot collide with a v1 string. `name` and `seed` are part of the hash, as in v1 |
| `upgradeAnyScene(json)` | Accepts a string or object. `v` undefined/0/1 → v1 path (`upgradeScene`, then `liftV1`-compatible). `v === 2` → strict `MixSchema` parse, falling back to `clampMix`. Any other `v` throws "Unsupported scene schema version". `upgradeScene` itself keeps throwing on `v: 2` (old callers stay valid; they are migrated one by one) |
| `clampMix(input)` | Per-parameter clamp from `PARAMS` and `FIRE_PARAMS`, bad choices and booleans to defaults, unknown keys dropped, layers deduplicated by type (first wins, at most `MAX_LAYERS`), `gain` clamped, name trimmed to 60. **Fuel blend rule:** if `fuel.gas + fuel.coal + fuel.electric > 1`, the three are scaled by `1/sum` (wood is the remainder). Deterministic and idempotent (test) |
| Size cap | Canonical JSON ≤ 8192 bytes, unchanged (SQLite `CHECK` and `SCENE_MAX_BYTES`). Test: the worst-case mix (60-character name, every number printed at maximum precision, both layers) is ≤ 6144 bytes, so there is headroom without a migration |

### 2.6 Storage, share links, My mixes, persist

| Place | Behaviour |
|---|---|
| `scenes` table | No schema change. `schema_v` stores 1 or 2; `scene_json` holds the canonical string; `hash` stays `UNIQUE`. Saved scenes stay immutable and deduplicated by hash. A SQLite backup of `/data` is documented in F9 (script `tools/backup-data.sh`) and taken before the F9 deploy and again before F26b turns the flag on; nothing writes v2 before F26b |
| `POST /api/scenes` | `upgradeAnyScene` → `canonicalMixJSON` → size check (the app counts bytes, the SQL `CHECK` counts characters; they differ for multi-byte names, so the cap test includes one) → `hashMix`. A fire layer is rejected with 400 `feature_disabled` while `FIRE_ENABLED=0` |
| `GET /api/scenes/:id` | Returns `{id, scene}` with the stored form (v1 or v2). v1 rows are returned exactly as today |
| Share links `/s/:id` | Unchanged; the page meta (`sharePage()`) describes layers ("Hearth and rain") |
| My mixes (`state/mixes.ts`) | `Mix = {id, label, scene: AnyScene}`, limit 50 in total. **Rollback safety:** v1 entries stay under the existing key `mixes`; entries with a fire layer are stored under a new key `mixes2`. A cached old client never reads `mixes2`, so it cannot drop or rewrite them (it re-saves only its own list). The new client merges both lists (newest first) and validates with `upgradeAnyScene`, dropping entries that fail, as today |
| Persist (`state/persist.ts`) | A v1 scene is stored under the existing key `scene`, as today. A v2 scene is stored under a new key `scene2` (the envelope stays `{v:1, data}`; the scene carries its own `v`), and writing one kind deletes the other key. Restoring prefers `scene2`, runs `upgradeAnyScene`, and resolves the preset id through `listPresets()` (the existing `getPreset(data.preset)` only knows rain ids and would blank a `fire/…` id). A fire layer found while the flag is off is dropped with a toast. An old client ignores `scene2` and restores its own `scene` |
| Deploy order | Expand, then contract: F9 and F12 ship **readers** (server, client) first; the first **writer** of v2 is the UI, and it sits behind the flag, so an old cached client never sees a v2 scene before the release |

### 2.7 Preset namespacing

Rain preset ids stay bare (`drizzle-leaves`): they appear in links, Alexa vocabulary and tests. New ids are namespaced: `fire/<slug>` and `mix/<slug>`. `listPresets()` returns `{id, kind: "rain" | "fire" | "mix", name, layers, scene}` for all of them; `PRESETS` and `PresetId` keep their rain-only meaning. The preset list is in 3.4. Alexa maps `/` to `-` for slot values (`fire-wood-hearth`).

### 2.8 Layer behaviour in the engine and the picture

- A layer's `gain` and `mute` are smoothed (200 ms) multipliers on that layer's output *and* its reverb send. A muted layer stops computing after the fade (its components are gated off), so a fire-only mix does not pay for the rain engine and the reverse.
- A mix without a rain layer makes the rain parts of `Engine` inactive (branch taken only when absent); wind stays and follows `shared.wind`. Fire-only presets set `wind.speed` themselves.
- `PARAMS.env.space` keeps its seven choices (`auto field street forest room car none`); the schema, the LLM output schema, the UI and Alexa see no new value. Two **internal** reverb spaces, `cabin` (RT60 0.35 s, warm, damped highs) and `hall` (RT60 2.2 s, bright), exist only in `reverb.ts`. `env.space = "auto"` resolves, when an unmuted fire layer exists, from `room.kind`: `living` → `room`, `cabin` → internal `cabin`, `hall` → internal `hall`, `outdoors` → `field`. An explicit `env.space` wins. With no fire layer the resolution is the v1 table, unchanged.
- `room.windowOpen` (0..1, default 0) blends the rain's transmission path from `indoors` (0) toward `porch` (1): the window ajar. At 0 the path is the v1 `indoors` path exactly.
- Solo is stored in the layer (decision log: per-layer gain, mute, solo). It is a mix state, so a shared link keeps it.
- Adding a layer from the UI adds it at 0 dB; the engine applies the pair trim (4.2). Presets carry their own gains (3.4).

## 3. Fire parameters

`FIRE_PARAMS` is frozen by F0a: ids, kinds, ranges, defaults, units, labels, the `level` flag and `available` (all `true` once the layer ships; `false` for a param whose component has not landed, so the schema can be frozen early and the UI shows only what works). Later jobs implement meanings; they do not change this table without a small additive PR to F0a's files and a note in the report.

Conventions: `S` = shown in the Simple view, `A` = Advanced only. Display units may differ from stored values (`fuel.moisture` is stored 0..1 and shown as wood moisture content, 10 % + 40 % × value). "Audio" and "Visual" say what the value drives; section 4 and section 7 give the models. A param that does not apply to the current housing or fuel is hidden in the UI (3.6) but keeps its value in the scene.

### 3.1 Parameter table (42)

**`fire`: the fire itself**

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `fire.intensity` | number | 0..1 | 0.6 | – | Intensity | S | Flame vigour `I`. Roar level `∝ I^0.7` (dB-compressed), event rates `∝ I^1.5`, centroid rises with `I` | Flame height and width ×0.4–1.6, light radius and brightness, particle spawn, scroll speed, bloom gain; hotter colour (yellow-white core) as it rises |
| `fire.size` | number | 0..1 | 0.4 | – | Size | S | Fire diameter `D = 0.1·30^size` m (0.1–3 m). Roar +6 dB across the range, roar corner and flicker frequency (`1.5/√D` Hz) fall, event amplitude rises, burn time of logs rises | Firebox and flame scale in world units, lazier motion (time ×`1/√size`), larger light pool |
| `fire.distance` | number | 0.3..30 | 2.5 | m | Distance | S | Distance chain (4.5): gain, low-pass, event masking, direct/reverb ratio | Camera distance: zoom, depth of field, how much of the room shows, particle size and blur |
| `fire.housing` | choice | `hearth` `stove` `wall` `pit` `chiminea` `camp` `candle` `torch` `forge` `sauna` | `hearth` | – | Housing | S | Enclosure, metal coupling, cavity tone and flue (3.2) | Which composition and surround is drawn (3.2, section 7.4) |

**`fuel`: what is burning**

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `fuel.species` | choice | `mixed` `pine` `oak` `birch` `cedar` `fruit` | `mixed` | – | Wood | S | Species multipliers on crackle rate, tail, brightness and clustering (3.3) | Bark and char colour, flame tint, white birch curls, ring pattern on cut ends |
| `fuel.logSize` | number | 4..40 | 14 | cm | Log size | A | Rate `∝ (14/L)^0.8`, amplitude `∝ (L/14)^0.5`, centroid `∝ (14/L)^0.3`, burn time | Log radius in the log pass |
| `fuel.moisture` | number | 0..1 | 0.15 | % MC shown | Dampness | S | Fewer, duller pops; sizzle bursts and steam whistle; roar −4 dB at 1 (4.4) | Cooler orange-red core, grey-white smoke ↑, steam wisps at log ends, sputter |
| `fuel.resin` | number | 0..1 | 0.3 | – | Resin | A | Sharper, brighter pops, heavier tail, more clustering, occasional spit | More sparks, yellower flame, sootier |
| `fuel.gas` | number | 0..1 | 0 | – | Gas | A | Steady 2–8 kHz hiss and combustion roar, crackle gated off, ignition whoosh | Blue base layer plus yellow soot tips, regular tongues, ceramic logs, no smoke or sparks |
| `fuel.coal` | number | 0..1 | 0 | – | Coal | A | Low rumble, glassy ticks, shifting clinks, little flame sound | Glowing cracked bed (voronoi fissures), little flame, ash on cooler spots |
| `fuel.electric` | number | 0..1 | 0 | – | Electric | A | Fan and motor hum, quantised bright crackle, relay click | LED ribbon flames on a loop, visible LED strip, pebble bed |

Wood is the remainder: `wood = 1 − gas − coal − electric` (the clamp rule in 2.5). The Simple view offers four fuel chips (Wood, Coal, Gas, Electric) that set the three axes one-hot; the sliders blend.

**`burn`: character of the sound**

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `burn.crackle` | number | 0..1 | 0.6 | – | Crackle | S | Scales event candidate acceptance and tick density (4.4). With low `fuel.moisture` this is the "crisp" fire | Spark and light-blip density |
| `burn.pop` | number | 0..1 | 0.5 | – | Pop size | A | Amplitude-range of the power law (tail exponent τ from 2.0 down to 1.3) | Size of spark bursts |
| `burn.roar` | number | 0..1 | 0.6 | – | Body | A | Level of the low-end bed (roar and lapping), 0 removes it | Light-pool "breathing" strength |
| `burn.hiss` | number | 0..1 | 0.3 | – | Hiss | A | Level of the 3–9 kHz hiss band | Steam and smoke wisps |
| `burn.flicker` | number | 0..1 | 0.5 | – | Flicker | A | Gust-LFO depth (0.15–0.6) and lapping depth | Flame flutter amplitude and light flicker depth |
| `burn.width` | number | 0..1 | 0.5 | – | Stereo width | A | Event pan spread and bed decorrelation | – |

**`stove`: metal housings** (shown for `stove`, `sauna`, `forge`, `chiminea`)

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `stove.door` | number | 0..1 | 1 | – | Door | S | 0 = closed: low-pass 1.5–3 kHz (−6 to −15 dB above 2 kHz), crackle −8 to −15 dB, body modes boosted, intake whoosh. 1 = open. Blend smoothed over 200 ms. Only `housing = stove` reads it; for every other housing the value is ignored by the engine and the UI hides it (3.6) | Glass door closed or open, glass soot gradient, reflection, contained glow |
| `stove.iron` | number | 0..1 | 0.5 | – | Iron ticking | A | Thermal-expansion tick rate `∝ |dT/dt|`, excited into the modal bank; continues while the iron cools | Faint shimmer above the stove and pipe |
| `stove.air` | number | 0..1 | 0.5 | – | Air vent | A | Intake whoosh level and the roar's air supply | Flame lean toward the vent, brighter, faster burn |

**`flue`: chimney**

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `flue.draft` | number | 0..1 | 0.4 | – | Draft | A | Roar air supply and draft-pulsation LFO (0.3–2 Hz), intake whoosh | Flame lean upward, smoke speed |
| `flue.moan` | number | 0..1 | 0.2 | – | Flue moan | A | Level of the wind-driven flue resonance (4.3). Needs `wind.speed > 0` | Gust-driven flame lean impulses |
| `flue.length` | number | 2..12 | 5 | m | Flue length | A | Tube resonances `f_n=(2n−1)c/4L`, `c ≈ 520 m/s` hot gas: L=4 m gives 32, 97, 162 Hz | – |

**`room`: where it is**

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `room.kind` | choice | `living` `cabin` `hall` `outdoors` | `living` | – | Room | S | Reverb space (`room`, `cabin`, `hall`, `field`) when `env.space = auto`, reverb send, outdoors has no walls | Backdrop: living room, log cabin, stone hall, night outdoors |
| `room.size` | number | 0..1 | 0.4 | – | Room size | A | RT60 ×0.7–1.4 and pre-delay within the kind | Room depth, light falloff, wall distance |
| `room.windowOpen` | number | 0..1 | 0 | – | Window ajar | A | Rain transmission blends `indoors` → `porch` (only matters with a rain layer) | Window glass reflection strength; the window is drawn whenever a rain layer exists |

**`foley`: small sounds** (0 = off; the toggle in the UI sets the stated default level)

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `foley.poker` | number | 0..1 | 0 (toggle 0.5) | – | Poker | S | Director-scheduled stirring: metal clink, 20–60 ticks, thump, then an intensity spike that decays over 10–30 s (4.6) | Poker silhouette stirs the logs; flare and spark burst |
| `foley.kettle` | number | 0..1 | 0 (0.5) | – | Kettle | S | Heats, ticks, boils, whistles, in bouts | Kettle on the hob or hearth with steam, only when the housing has a place for it |
| `foley.clock` | number | 0..1 | 0 (0.4) | – | Clock | S | Tick-tock at 1 Hz, two alternating tunings, pendulum jitter | Clock face in the living-room backdrop |
| `foley.purr` | number | 0..1 | 0 (0.4) | – | Cat purr | S | Glottal pulse train near 25 Hz with formants; bouts of 20–120 s | A sleeping cat silhouette on the rug |
| `foley.night` | number | 0..1 | 0 (0.5) | – | Night ambience | S | Crickets (3 voices) and a far owl for `camp`, `pit`, `outdoors` | Stars and tree line already drawn; the level only brightens a few fireflies |

**`life`: the director** (section 5)

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `life.mode` | choice | `tended` `steady` `sleep` | `tended` | – | Lifecycle | S | `tended`: repeating cycles (kindle, roar, burn down, log added). `steady`: constant `I`, settle events only. `sleep`: one burn-down to embers over `life.sleepMin` | Burn level drives flame height, log count and char, ember bed heat |
| `life.start` | choice | `kindle` `burning` `embers` | `burning` | – | Start | A | Phase at scene time 0 (`kindle` plays the lighting ritual) | Same |
| `life.arcMin` | number | 5..120 | 25 | min | Cycle length | A | Period of a tended cycle | – |
| `life.logs` | number | 0..1 | 0.5 | – | Log feeding | A | Chance that a cycle ends with a fresh log and how deep burn-down goes | New log slides in |
| `life.collapse` | number | 0..1 | 0.5 | – | Settling | A | Collapse and settle event rate | Log shifts, surge, spark burst |
| `life.sleepMin` | number | 10..480 | 60 | min | Sleep burn-down | A | Time from full fire to embers in `sleep` mode | – |

**`look`: picture only** (stored in the scene and the hash, no audio effect)

| id | type | range | default | unit | label | lvl | Audio | Visual |
|---|---|---|---|---|---|---|---|---|
| `look.glow` | number | 0..1 | 0.6 | – | Ember glow | A | – | Ember bed emissive strength, light colour warmth |
| `look.smoke` | number | 0..1 | 0.4 | – | Smoke | A | – | Smoke layer density (also rises with dampness) |
| `look.sparks` | number | 0..1 | 0.5 | – | Sparks | A | – | Spark and ember particle count |
| `look.haze` | number | 0..1 | 0.5 | – | Heat haze | A | – | Refraction offset above the flame (≤ 3 px at 1080p) |
| `look.tint` | choice | `natural` `amber` `rose` `violet` `green` `blue` | `natural` | – | Flame tint | A | – | Colour ramp tint ("mystic fire"; the LED colour for `fuel.electric`) |

The `shared.visual` group (`timeOfDay`, `flash`, `glass`, `blur`) is the existing one. `timeOfDay` is read by the fire renderer for the ambient colour of the room and of the window exterior.

### 3.2 Housing

A housing sets the acoustic enclosure, the metal coupling, the cavity colour and the composition. These constants live in `packages/engine/src/fire/housing.ts` (audio) and `apps/web/src/visuals/fire/types/` (picture); the audio table:

| `fire.housing` | enclosure `e` | metal | hollow (Hz) | flue | Composition (section 7.4) |
|---|---|---|---|---|---|
| `hearth` | 0.4 | 0 | – | yes | Stone arch, mantel, open hearth |
| `stove` | `0.6 + 0.4·(1−door)` | 0.7 → 1.0 | – | yes | Cast-iron stove, glass door |
| `wall` | 0.5 | 0 | – | no | Contemporary wall unit (slate, plaster): gas logs or LED flames |
| `pit` | 0.1 | 0.2 | – | no | Ring of stones on a patio |
| `chiminea` | 0.2 | 0.4 | 60–150 | chimney throat | Terracotta body with a mouth and a throat |
| `camp` | 0 | 0 | – | no | Campfire or bonfire, night sky, tree line, log seat |
| `candle` | 0.3 | 0 | – | no | A candle in a dark room |
| `torch` | 0 | 0 | – | no | A wall or stake torch |
| `forge` | 0.5 | 0.9 | – | yes (bellows pulse) | Brick forge with an anvil silhouette |
| `sauna` | 0.9 | 0.8 | – | yes | Stove with a stone pile; water on the stones hisses |

### 3.3 Wood species

Multipliers applied to the wood fraction of the crackle model (4.4). The values are in `packages/engine/src/fire/species.ts`.

| Species | rate × | tail τ shift | pop centre (kHz) | cluster p | other |
|---|---|---|---|---|---|
| mixed | 1.0 | 0 | 3.5 | 0.25 | – |
| pine | 1.5 | −0.2 | 3–6 | 0.35 | occasional spit hiss; sootier |
| cedar | 1.3 | −0.1 | 3–5 | 0.30 | aromatic spit, yellow-orange |
| oak | 0.5 | +0.1 | 2.5 (×0.8 body) | 0.15 | low steady roar, long burn, deep orange coals |
| birch | 1.4 (small amplitude) | +0.2 | 3–7 | 0.25 | bark-curl hiss, white bark in the picture |
| fruit | 0.6 | +0.1 | 2.5–4 | 0.15 | sweet, soft pops, pinker embers |

### 3.4 Presets

Fire presets set the axes, the housing and the room. `FIRE_PRESETS` ids are frozen by F0a (values in `packages/scene/src/fire/presets.ts`). Only the parameters that differ from the defaults are listed; `seed` is a fixed number per preset (101 upward).

| Preset id | Name | Housing | Fuel | Key values |
|---|---|---|---|---|
| `fire/wood-hearth` | Wood hearth (hero) | hearth | mixed wood | crackle 0.6, moisture 0.15, room living, intensity 0.6, distance 1.7 |
| `fire/wood-stove` | Wood stove | stove | oak | door 0.4, iron 0.6, room cabin, distance 1.65 |
| `fire/stove-open` | Stove, door open | stove | mixed | door 1, air 0.6 |
| `fire/gas-log` | Gas log | wall | gas 1 | crackle 0.1, hiss 0.5, roar 0.4, moisture 0 |
| `fire/coal-grate` | Coal fire | hearth | coal 0.9, gas 0.1 (sums to 1) | crackle 0.5, roar 0.5, intensity 0.55 |
| `fire/electric-flame` | Electric flame | wall | electric 1 | room living, intensity 0.5, tint amber |
| `fire/campfire` | Campfire | camp | mixed wood | size 0.45, distance 1.75, moisture 0.3, night 0.5, room outdoors |
| `fire/bonfire` | Bonfire | camp | pine | size 0.85, intensity 0.9, distance 2.5, pop 0.7, roar 0.8, room outdoors |
| `fire/fire-pit` | Fire pit | pit | oak | size 0.4, room outdoors, night 0.4, distance 1.7 |
| `fire/chiminea` | Chiminea | chiminea | mixed | size 0.3, flue.draft 0.5, room outdoors, distance 1.4 |
| `fire/candle` | Candle | candle | gas 1 (rendered by the candle flame model in `candle.ts`, owned by F5; the gas hiss is replaced by a flicker-modulated narrow hiss, the whoosh is off) | layer +5 dB, size 0, intensity 0.55, crackle 0, hiss 0.6, distance 0.8, room living |
| `fire/torch` | Torch | torch | pine, resin 0.8 | layer −2.5 dB, size 0.25, flicker 0.9, roar 1, room outdoors, distance 1.8 |
| `fire/forge` | Forge | forge | coal 0.7 | stove.air 0.9, draft 0.8, iron 0.9, room hall |
| `fire/sauna-stove` | Sauna stove | sauna | birch | door 0.6, iron 0.8, hiss 0.5, room cabin, distance 2 |
| `fire/leaf-pile` | Burning leaves | camp | birch, moisture 0.8 | crackle 0.9, hiss 0.8, smoke 0.8, room outdoors, distance 1 |
| `fire/embers` | Last embers | hearth | oak | life.start embers, intensity 0.3, life.logs 0, mode steady, distance 1, roar 0.8 |
| `fire/yule-log` | Yule log | hearth | oak | layer +0.15 dB, logSize 32, size 0.6, life.arcMin 60, room hall, clock 0.4 |

Combined mixes (`mix/…`) hold both layers and carry their own layer gains, `shared.env` and wind:

| Preset id | Name | Layers | Notes |
|---|---|---|---|
| `mix/hearth-rain` | Hearth and rain (hero mix) | `fire/wood-hearth` + `window-storm` softened | listener `indoors`, rain −5 dB, fire 0 dB, window visible |
| `mix/cabin-storm` | Cabin in a storm | `fire/wood-stove` + `distant-thunderstorm` | listener `indoors`, room cabin, wind 0.45, thunder 4 km |
| `mix/hall-thunder` | Stone hall in a thunderstorm | `fire/yule-log` + `tin-roof-night`, thunder on | listener `indoors`, room hall |
| `mix/campfire-drizzle` | Campfire in the drizzle | `fire/campfire` + `drizzle-leaves` | listener `open`, rain −8 dB |
| `mix/sleepy-embers` | Sleepy embers | `fire/wood-hearth` in `sleep` mode (60 min) + soft rain | listener `indoors`, rain intensity 0.45 at −14 dB, wind speed 0, fire distance 2.5 m, cat purr 0.3 |

`generateFire(seed, hint?)` draws a point: a housing, a fuel blend (a Dirichlet-like draw with wood favoured), species, size and moisture from beta-shaped distributions, a room consistent with the housing (outdoor housings get `outdoors`), and a name from two word lists ("Amber Hearth", "Slow Pine Stove"). Tests: 1000 seeds all validate, none is silent, and the loudness stays within the preset bounds (4.2).

### 3.5 Derived quantities (shared by audio and visuals)

`packages/scene/src/fire/derive.ts` exports pure functions so audio and picture never disagree (the web visuals import them; the engine does not import the scene package at runtime except for types, so the engine has a copy generated from a shared table in F1 and checked by a test that both give identical numbers):

| Quantity | Definition |
|---|---|
| `D` (m) | `0.1 · 30^size` |
| `woodFraction` | `1 − gas − coal − electric` |
| `enclosure e` | housing table (3.2); stove blends with `door` |
| `flickerHz` | `1.5 / √D`, jittered ±15 % |
| `fireDb(d)` | `−17·log10(d / 2.5)`, clamped to −20..+8 dB (about −5 dB per doubling) |
| `nearestPreset(params)` | Nearest `FIRE_PRESETS` entry by weighted distance over the axes; used for the label and the visual composition (with hysteresis) |

### 3.6 UI gating

Which parameters appear for which housing and fuel (the Simple/Advanced split is in 7.2):

| Param or group | Shown when |
|---|---|
| `stove.*` | `housing ∈ {stove, sauna, forge, chiminea}` |
| `flue.*` | `housing ∈ {hearth, stove, chiminea, forge, sauna}` |
| `fuel.logSize`, `fuel.species`, `fuel.resin`, `fuel.moisture`, `burn.crackle`, `burn.pop` | `woodFraction > 0.1` |
| `fuel.electric` look params (`look.tint` as LED colour) | `electric > 0.1` |
| `foley.kettle` | `housing ∈ {hearth, stove, sauna}` |
| `foley.night` | `housing ∈ {camp, pit, chiminea}` or `room.kind = outdoors` |
| `room.windowOpen` | a rain layer exists |

## 4. Audio engine

### 4.1 Structure

The fire is an optional object inside the existing `Engine`; the rain code path is not restructured. Everything below lives in `packages/engine/src/fire/`.

```ts
// engine.ts, additions (rain code untouched)
class Engine {
  private fire: FireVoice | null = null;        // null while there is no fire layer
  setMix(mix: AnyScene, rampSec: number): void  // setScene(scene, r) === setMix(liftV1(scene), r)
  setLayer(type: "rain" | "fire", gain: number, mute: boolean, rampSec: number): void
  pushFireTimeline(chunk: FireTimelineChunk): void
  dropFireTimelineAfter(t: number): void
  drainFireEvents(out: FireEngineEvent[], beforeFrame?: number): number
}
```

`setParams` keeps accepting `DeepPartial<Scene>` for rain and shared paths; a new `setFireParams(DeepPartial<FireParams>, rampSec)` takes the fire layer's groups. Parameter changes are smoothed (20–200 ms one-pole; biquad coefficients are never switched abruptly, they follow a smoothed `fc`).

![fp-engine-mixer](images/fireplace/fp-engine-mixer.svg)
*Figure 3. Engine mixer: layers, shared reverb, shared limiter*

> [!note]- Mermaid source for fp-engine-mixer ([SVG](images/fireplace/fp-engine-mixer.svg))
> ```text
> flowchart LR
>   scene["Mix (v1 lifted or v2)"] --> split["setScene: shared + layers"]
>   subgraph Rain["Rain layer (unchanged code path)"]
>     bed["bed + patter + drops"]
>     thunder["thunder"]
>   end
>   subgraph Fire["Fire layer (null when absent)"]
>     fbed["bed bus"]
>     fev["event bus"]
>     ffoley["foley bus"]
>     house["housing + distance chain"]
>   end
>   wind["Wind (shared)"]
>   split --> Rain
>   split --> Fire
>   split --> wind
>   bed --> rg["rain gain"]
>   thunder --> rg
>   fbed --> house
>   fev --> house
>   ffoley --> house
>   house --> fg["fire gain"]
>   rg --> sum["mid / side sum"]
>   fg --> sum
>   wind --> sum
>   rg -- send --> rev["Reverb (one FDN, space from env or fire room)"]
>   fg -- send --> rev
>   rev --> sum
>   sum --> tone["tone"] --> lim["soft limiter"] --> out(["L / R"])
> ```

Where the fire joins the existing block loop (design §5; `engine.ts` `updateBlock` and the per-sample loop):

1. `updateBlock()` (every 128 samples, absolute) gets one extra call, `fire?.block(ctx)`. `ctx` carries the smoothed fire params, the timeline curves at block time, `windGust` (the wind voice's current gust envelope) and `quality`. The fire fills `fireMid[128]`, `fireSide[128]` and `fireSend[128]` (reverb send) with its output for the block.
2. **Rain layer gain.** The rain layer's gain, mute and solo reach the rain code as one multiplier `rainMul` folded into the *existing block-rate trims* (`DROP_TRIM`, `BED_TRIM`, `PATTER_TRIM`, `THUNDER_TRIM`, `CRACK_TRIM`, which already reach the reverb send through `ambienceSend`). Wind is shared and is not scaled. `rainMul` is exactly `1.0` when there is no fire layer, the rain gain is 0 dB, and rain is not muted or soloed out; multiplying by `1.0` is exact in IEEE-754, so rain output does not change by one bit (test). F1 finds the exact sites; the byte-identity test over all nine presets is the contract. A muted or soloed-out rain layer fades over 200 ms and then stops computing.
3. In the per-sample loop, guarded by `if (fire !== null)`, `dryMid += fireMid[i]`, `drySide += fireSide[i]` and `ambienceSend += fireSend[i]` are added **before** the reverb input and the master. When `fire === null` the guarded statements are not executed, so rain output is not changed by one bit (adding a zero would turn `-0` into `+0`).
4. The reverb, master tone and soft limiter are the existing ones. The limiter sees the sum.

Why mid/side and not L/R: the existing master works on mid/side, and a fire is mostly a centred point source with a few panned events.

### 4.2 Gain staging

| Constant | Value | Set by |
|---|---|---|
| `FIRE_BED_TRIM`, `FIRE_EVENT_TRIM`, `FIRE_FOLEY_TRIM` | 0.18, 2.4, 0.08 | `fire/trims.ts` |
| `PAIR_TRIM_DB` | −3 dB on **each** layer while the mix *contains* both layers, whether or not one is muted (so muting fire never makes rain jump; removing a layer ramps the trim out over 1 s). Applied inside `rainMul` and the fire gain | F1 (in `gain-staging.ts`); checked by F8a |
| Layer gain | −24..+6 dB, smoothed 200 ms | scene |
| Ceiling and knee | Soft knee at −6 dBFS. The sample ceiling is −3.1 dBFS with audible fire, 0.89 with directed rain alone, and 0.944 with undirected rain alone | `gain-staging.ts` |

**Loudness targets** (measured with `tests/audio/loudness.ts`, the BS.1770 K-weighted 3 s short-term loudness the repo already uses, first 3 s skipped). Reference measured on master (30 s renders, medians): the nine rain presets lie between −22.5 and −15.4 LUFS with a median of about −20, and their sample peaks between −10.6 and −3.5 dBFS.

| Case | Target |
|---|---|
| Every fire preset at its own values, fire-only, 120 s | median short-term loudness **−20 ± 2 LUFS** (−22..−18) |
| Fire presets, `tended`, 300 s | p5–p95 ≤ 3 LU, 3 s spread ≤ 3 LU, 10 s change ≤ 1.5 LU (the rain "directed" limits in `loudness.test.ts`) |
| Fire presets, `steady`, 120 s | p5–p95 ≤ 2.0 LU (crackle makes it wider than rain's 1.2) |
| Every render in CI | peak < −1 dBFS (hard); preset peaks ≤ −3 dBFS in 300 s (target) |
| Combined mixes (`mix/*`) | median ≤ −17 LUFS; limiter engaged on < 5 % of samples; each layer alone (the other muted) within ±2 LU of its own target minus 3 dB (the pair trim stays) |
| Interaction | adding a fire layer at 0 dB to a rain layer at 0 dB raises the median by ≤ 3 LU |

### 4.3 Components

Each component is gated by a `Gate` with a smooth 50 ms ramp on/off. When a gate is closed the component is not computed. All filter state is scalar fields and `Float64Array`/`Float32Array` tables allocated at construction (the engine's mix buffers are `Float64Array`; fire output buffers match them; no `Math.fround` is needed because cross-engine bit equality is not a goal, risk 11); nothing allocates in `render`. Denormals are flushed by adding and subtracting 1e-20 in recursive filters and by clamping envelopes to 0 below 1e-12. Measured CPU cost per preset is in 4.9.

| Component (file) | Model | Active when |
|---|---|---|
| **Roar** (`bed.ts`) | White noise → three one-pole low-passes near 40, 250, 1600 Hz, weighted so the sum falls about 7.5 dB/oct from 40 Hz to 4 kHz (α ≈ 2.5, Chadwick & James) → `× gust(t)` → HP 25 Hz. Level `∝ I^0.7` compressed to +6 dB over `size`; corner moves down with size; `burn.roar` scales; the wood fraction and `fuel.moisture` (−4 dB at 1) shape it. Low band (< 250 Hz) is excluded from the distance low-pass | `burn.roar > 0` |
| **Gust** | LP noise 0.3–3 Hz (`flickerHz = 1.5/√D` ±15 %) with depth `burn.flicker` 0.15–0.6, plus slow draft drift (gain depth 0.32 → 0.045, at most −0.40/+0.38 dB) | always |
| **Lapping** (`bed.ts`) | LP-noise → 2nd-order resonator (centre 25–60 Hz lower for larger fires, Q 3–8) → drive 10–100× → `tanh` → HP 25 Hz, envelope correlated with the gust LFO; level −20..−8 dB re roar. The clip gives 60–200 Hz harmonics so a laptop speaker has body | `burn.roar > 0`, `burn.flicker > 0` |
| **Hiss** (`bed.ts`) | HP 3 kHz noise × (LP noise < 1 Hz)², plus moisture hiss: 3–9 kHz bursts 20–300 ms, level `∝ moisture · I` | `burn.hiss > 0` or `moisture > 0.1` |
| **Crackle** (`crackle.ts`, `voices.ts`) | See 4.4 | wood fraction > 0.02 |
| **Gas** (`gas.ts`) | 2–8 kHz band-passed noise with 5–30 Hz AM (depth 5–20 %), plus a 100–400 Hz combustion roar from the roar band; ignition whoosh (noise swell 0.1–0.4 s with BP sweep 100 → 1200 Hz, plus a 40–80 Hz "fump" 150 ms) when the fire lights or `fuel.gas` rises through 0.5 | `fuel.gas > 0.02` |
| **Coal** (`coal.ts`) | LP brown noise < 120 Hz rumble, 0.3–3 events/s: glassy ticks (modal pings, Q 50–200, 3–8 kHz, decay 10–60 ms) and clinks (2–3 inharmonic partials 1.5–4 kHz) | `fuel.coal > 0.02` |
| **Electric** (`electric.ts`) | Fan: motor hum at 100 Hz (2× 50 Hz mains; a preset may pick 120 Hz) with partials 2–6 at −6 dB each from recursive oscillators, blade pass `blades × rev/s` (5 × 25 = 125 Hz, ±1–3 % wobble), broadband air 500–1500 Hz and 3–5 kHz; thermostat relay click (1–2 ms, 2–5 kHz) in rare events; **fake crackle**: 1–4 events/s, narrow amplitude range (6 dB), no clusters, quantised timing | `fuel.electric > 0.02` |
| **Stove body** (`stove.ts`) | Modal bank of 8 inharmonic modes (80–1200 Hz, decay 0.3–1.5 s) excited by crackle, thumps and thermal ticks; door blend (3.1); intake whoosh (band-passed noise 150–600 Hz ∝ `flue.draft`, `stove.air`) | housing metal > 0 and ringing |
| **Thermal ticks** (`stove.ts`) | Poisson (thinned) with rate `∝ |dT/dt|` of the director's heat curve (0.05–1/s), power-law amplitude, impulses into the modal bank; **continue after the fire dies**, and in `embers` | metal housing |
| **Flue** (`flue.ts`) | 2–3 band-pass resonators at `f_n = (2n−1)·c/(4L)` (`c ≈ 520 m/s`, L = `flue.length`), Q 15–60, driven by gust-modulated LP noise; the moan's gain glides at 0.1–0.5 Hz and follows the wind voice's gust envelope. Chiminea adds a firebox hollow resonance 60–150 Hz. Draft pulsation LFO 0.3–2 Hz modulates the roar air supply | `flue.moan > 0` and `wind.speed > 0`; housing has a flue |
| **Housing** (`housing.ts`) | Enclosure `e`: a low-pass blend (closed stove 1.5–3 kHz) on events and hiss, body-mode boost, `metal` coupling gain | always |
| **Distance** (`distance.ts`) | 4.5 | always |
| **Foley** (`foley/*.ts`) | 4.6 | per toggle |

Typical total with a wood hearth and no foley: measured as 0.79 to 0.85 `rainUnit` for the whole fire layer (section 4.9).

### 4.4 Crackle: the signature

The crackle is the part that decides whether the fire sounds fake. Rules in the code:

1. **Candidates are absolute and fixed-rate.** For each event type `T` (tick, pop, sizzle) and each 1 s bin `b`, `n = Poisson(λmax_T)` candidates are drawn from `hash(seed, FIRE_BASE+T, b)` (count, then sorted uniform times, then per-candidate `u_accept`, `u_amp`, `u_pan`, `u_voice`). `λmax`: tick 140/s, pop 24/s, sizzle 12/s. The first and last bins are lazily generated into a 3-bin ring (no allocation: preallocated typed arrays of 256 candidates). Times are in absolute sample positions (`Math.floor(sec·rate)`), never relative to a block.
2. **Parameters thin, they never reshuffle.** A candidate is accepted if `u_accept < rate_T(t) / λmax_T`. `rate_T(t)` is the product of the director's `burn` curve (`∝ I^1.5`), `burn.crackle`, species, log size, dampness, wood fraction and the distance masking. `rate_T(t)` is clamped to `λmax_T` (acceptance ≤ 1; the calibration test checks that no preset reaches the clamp more than 1 % of the time). Changing a parameter changes which candidates pass, not where candidates are, so the sequence stays stable (and the toggling of one layer does not move the others).
3. **Amplitude is a truncated power law.** Energy pdf `∝ E^−τ` on `[E_min, E_max]` (a 36 dB amplitude range; truncation is mandatory, the mean diverges for τ ≈ 1.5 without it). Inverse CDF: `E = (E_min^(1−τ) − u·(E_min^(1−τ) − E_max^(1−τ)))^(1/(1−τ))`, `A = √E`. `τ = 2.0 − 0.7·burn.pop + species τ shift` (3.3; a positive shift means smaller pops), clamped to 1.3–2.1 (research range 1.3–1.6 for paper, widened for the "pop size" control; default `burn.pop` 0.5 gives 1.65). The detected peak-amplitude density then falls as `A^−(2τ−1)` (slope −2 at τ 1.5, −2.3 at 1.65). The candidate's `u_amp` is mapped at accept time, so `burn.pop` rescales sizes smoothly.
4. **Clusters.** Each accepted event spawns a child with probability `p = species.cluster · (0.4 + 0.6·resin)` after an exponential delay (3–80 ms) with amplitude 0.3–0.8 of the parent, up to depth 3. The child's randoms come from `hash(parentId)`, so clusters are deterministic and reproducible.
5. **Voice types** (24-voice pool, steal the oldest with a 5 ms fade; q1 12 voices, q0 6):

| Type | Duration | Model |
|---|---|---|
| tick / snap | 1–4 ms | 1–3-sample impulse or 0.5–3 ms noise burst → one biquad BP (fc 1–6 kHz, Q 1–4) |
| pop | 5–40 ms | damped sine, 2–3 inharmonic modes (1 : 2.3 : 4.1, decay τ 5–20 ms, log-normal jitter) + a tick |
| sizzle | 20–300 ms | noise × attack/decay envelope, 3–9 kHz, no pitch (moisture) |
| thump (director) | 80–300 ms | 40–150 Hz damped sine + a cluster of 20–60 ticks over 0.2–0.5 s (log shifts, collapse, log added) |
| glassy tick (coal) | 10–60 ms | modal pings, Q 50–200 |

6. **Stereo.** Per-event pan from `u_pan`, spread `burn.width · (0.3 + 0.7·size)`; only events above −30 dB re the largest pan wide (the rest stay near the centre, to avoid the "ping-pong" feel); ITD ≤ 0.3 ms on pops only (q2).
7. **Spectrum guard.** Tick energy stays below 16 kHz so MP3 at 128 kbps does not smear it (checked after encode, section 8).

Target rates at intensity 1, audible events per second (harness bounds for the `λ_T(t)` ceilings, not constants in code; dry oak at intensity 1 measures 10.07 ticks and 0.69 pops/s, and the 60 s default renders do not all deliver 8–25 ticks/s): kindling 40–100 tiny; dry hardwood steady 8–25 ticks plus 0.3–2 big pops; wet wood 2–8 ticks, 0.1–0.8 steam pops, sizzle; embers 0.3–3; gas ≈ 0; coal 0.3–3.

### 4.5 Distance and room

| Stage | Rule |
|---|---|
| Gain | `fireDb(d) = −17·log10(d/2.5)` (about −5 dB per doubling), clamped −20..+8 dB (30 m gives −18 dB, 0.3 m gives +8 dB); near-field floor at 0.3 m. The smoke test renders every preset also at distance 0.3 and 30 m and holds the −1 dBFS rule |
| Low-pass | one-pole at `14 kHz/(1 + 0.15·d)`, plus a second pole beyond 8 m; the roar's low band (< 250 Hz) bypasses it |
| Event masking | an event whose `A · gain(d)` is below −62 dBFS-equivalent is dropped at accept time (deterministic), so a far fire is a low steady roar with occasional pops |
| Direct/reverb | the reverb send rises with distance (direct-to-reverberant ratio about +10 dB at 1 m to −5 dB at 10 m); the one existing reverb renders the room |
| Rooms | `env.space` = `room` (living, RT60 0.4–0.6 s), internal `cabin` (0.3–0.5 s warm, damped highs), internal `hall` (1.5–3 s bright), `field` (outdoors). F1 adds `cabin` and `hall` to `reverb.ts` as new table rows keyed by an internal `RoomSpace` type; `PARAMS.env.space` and the old rows are not changed (2.8) |
| Outdoors | no walls; reverb send small; low-pass slightly stronger; wind bed from `shared.wind` |
| Rain through the window | Existing transmission path of rain under `indoors`. `room.windowOpen` blends toward `porch` (2.8). The fire is *not* put through that path |
| Duck | when a rain layer is present and heavy, the fire's 3–9 kHz sizzle band is ducked 2–4 dB (rain masks it first) via a smoothed gain from the rain's bed level; this is a one-way coupling with a 1 s smoother, tested for determinism |

### 4.6 Foley

All foley comes from the director events (section 5.4) plus a few continuous voices. Levels are `foley.*` values.

| Foley | Model |
|---|---|
| Kettle | heating ticks (bubbles: sine sweeping base → ×2.718 over 10–80 ms, base 500–3000 Hz), boiling roar (noise 200–1500 Hz, level ramps over 30–120 s), whistle (one biquad BP at 2.5–3.5 kHz Q 40–100, 2nd harmonic −20 dB, ±3–5 % pitch with steam flow, 3–10 s ramp), cooling |
| Clock | tick-tock alternating two tunings (±5–10 %), 1 Hz, pendulum jitter ±0.3 %; each tick: noise → HP 200 → three BP bands near 6.5 kHz, 3.2 kHz, 1.4 kHz (decays 30, 20, 10 ms), escapement blips at 10 and 8 kHz, body resonance BP 1200 Hz Q 3. Event-gated, ~0 cost between ticks |
| Cat purr | glottal-like narrow pulse train near 25 Hz (21–27, duty 15–25 %) → two formants near 150 and 400 Hz → LP 800 Hz, faint breath noise, egressive/ingressive phases (22 vs 23 Hz, 2–3 s), jitter ±3–5 %; harmonics carry it on small speakers |
| Poker | metal clink (3 partials 1–4 kHz, decay 30–150 ms), 20–60 ticks over 0.3 s, 60–120 Hz thump, then an intensity spike decaying over 10–30 s (the director adds it to `burn`) |
| Night | three cricket voices (pulse trains with temperature-dependent rate) and a far owl for `camp`, `pit`, `chiminea`, `outdoors`; fades with `foley.night` |
| Water on the stones (sauna) | director event: a 0.5–2 s steam hiss burst plus stove iron tick burst |

### 4.7 Fire signal graph

![fp-fire-graph](images/fireplace/fp-fire-graph.svg)
*Figure 4. Fire layer signal graph*

> [!note]- Mermaid source for fp-fire-graph ([SVG](images/fireplace/fp-fire-graph.svg))
> ```text
> flowchart TB
>   drive["FireDrive per block:<br/>I, heat, mass, draft, gust, flares<br/>(params x timeline curves)"]
>   subgraph Bed
>     roar["roar: 3 one-pole bands x gust"]
>     lap["lapping: resonator + tanh"]
>     hiss["hiss: HP noise x AM"]
>     gasb["gas: 2-8 kHz band + ignition"]
>     hum["electric: hum + fan"]
>   end
>   subgraph Events
>     sched["candidate streams<br/>(absolute time, thinned)"]
>     pool["voice pool, 24 voices:<br/>tick, pop, sizzle, thump, glass, relay"]
>     modal["stove modal bank<br/>(only while ringing)"]
>   end
>   subgraph Foley
>     kettle["kettle"]
>     clock["clock"]
>     purr["purr"]
>     poker["poker"]
>     night["night"]
>   end
>   flue["flue: tube resonators x wind"]
>   drive --> Bed
>   drive --> sched
>   sched --> pool
>   pool --> modal
>   drive --> flue
>   Bed --> housing
>   pool --> housing
>   modal --> housing
>   flue --> housing
>   housing["housing: door LP, body blend"] --> dist["distance: gain, LP, masking, send"]
>   Foley --> dist
>   dist --> pan["mid/side + reverb send"]
>   sched -. "visual events" .-> ring[("FireEventRing")]
> ```

### 4.8 Determinism and block-size invariance

- **Streams.** Randomness comes from `hash(seed, layerId, voiceIndex)` (existing `dsp/rng.ts`) and the `Rng` xoshiro128**. Fire layer ids are `FIRE_BASE = 0x66697200` plus the component code below. Rain uses small integers (1–22) and director constants `0x6576`, `0x67757374`, `0x6e6f6973`, `0x7065616b`, `0x63656c6c`; the fire range cannot collide with them.

| Code | Component | Code | Component |
|---|---|---|---|
| 0x01 | roar noise | 0x20 | gas |
| 0x02 | lapping | 0x21 | coal |
| 0x03 | hiss | 0x22 | electric |
| 0x04 | side (decorrelated) noise | 0x30 | thermal ticks |
| 0x10 | tick candidates | 0x31 | modal bank (detune) |
| 0x11 | pop candidates | 0x40 | flue |
| 0x12 | sizzle candidates | 0x50–0x55 | kettle, clock, purr, poker, night, sauna |
| 0x13 | cluster children | 0x60–0x6f | director (section 5) |
| 0x14 | pan / ITD | 0x70–0x7f | UI-only visual randomness |
| 0x15 | voice parameters | | |

- One hash stream per component *and* per event type: switching a component on does not shift another's sequence.
- Control runs at absolute 128-sample boundaries (the existing `BLOCK`); a `render(frames)` of any length, including partial blocks of 1, 100, 128, 1000 and 4096 frames, produces identical samples (extends the existing partial-block test to a fire mix).
- Floating point: scalars and mix buffers are plain doubles (`Float64Array`, as the engine's buffers); tables may be `Float32Array`. No `Math.fround`. The server (Bun/JSC) and the browser (V8) must render the same 2 s golden hash for a fixed fire scene on the CI runner; cross-engine bit equality is not required (different engines may differ in the last bit), only seed-stable behaviour inside one engine.
- NaN and denormal guards: every voice output passes `isFinite` in debug builds (tests run with `HP_DEBUG_FINITE=1`), `render` clamps output to ±4 before the limiter, and every recursive filter has a flush.
- No `Math.random`, no `Date.now`, no allocation in `render` (a heap-growth test like the existing one runs for a fire mix).

### 4.9 CPU budget

| Quantity | Limit |
|---|---|
| Cost unit | 1 `rainUnit` = the median engine cost per rendered second of the nine rain presets at quality 2, measured by `tools/bench.ts` in F0b on the same machine and run |
| Fire layer alone | ≤ **1.0** `rainUnit` per stream, for every fire preset including all foley on |
| Rain + fire | ≤ **2.0** `rainUnit` |
| Gating | a component whose gate is closed costs < 1 % of its open cost (measured) |
| CI assertion | ratio ≤ 1.25 (noise margin) in a `bun test` run over a 20 s render; the PR evidence reports the stricter 1.0 number from three runs |
| Inventory | per-component ns/sample in `tools/fire-bench.ts` |
| Component caps (in `rainUnit`, worst case of the component alone) | shell, distance and housing (F1) 0.05; bed, gust and noise (F3) 0.30; crackle and voices (F4) 0.20; gas, coal, electric, candle (F5) 0.15 (the three fuels blended at once count together); stove, modal and flue (F6) 0.20; foley, all on (F7) 0.10. The caps sum to 1.0; `tools/fire-bench.ts` measures the total for every preset and for an everything-on scene |
| Measured | 1 `rainUnit` = 11.38 ms of CPU per rendered second on an Apple M3 Max. Fire alone measures 0.79 to 0.85 `rainUnit` over the presets, rain + fire 1.50 (`tools/fire-bench.ts`, 3-run medians; caps 1.0 and 2.0). The everything-on stress scene (all fuels, all foley, every parameter at maximum; not a preset) measures about 1.05 against 1.0, and mix/cabin-storm about 2.0 against 2.0 (within ±10 % machine noise). The audio quality tiers (4.10) and the capacity accounting in `MAX_RENDER_UNITS` (12 recommended at 1 CPU and 256 MiB, `docs/load-fire.md`) cover them |

### 4.10 Quality tiers

The existing `quality` option (0, 1, 2) applies. q2: all components. q1: voices 12, no side generator, stove modes 4, no ITD, no night crickets. q0: voices 6, roar plus crackle plus distance only, foley limited to the clock. The visual quality governor (7.6) does not change audio quality.

### 4.11 Events for the picture

The engine publishes fire events through its own `FireEventRing` (256 entries, same drain contract and 30 Hz drain as the rain `EventRing`; it does not change the existing ring), because crackle rate is higher than rain's visual events:

```ts
type FireEngineEvent = {
  frame: number;                 // absolute sample frame, as rain events
  kind: "tick" | "pop" | "thump" | "sizzle" | "flare" | "gust" | "log" | "poker" | "ignite" | "collapse" | "relay";
  x: number;                     // -1..1 pan (screen x = (x+1)/2)
  amp: number;                   // 0..1, perceptual (after distance masking)
};
```

Only events with `amp > 0.08` are emitted for ticks (limit 20/s overall), all pops and thumps are emitted. Events are emitted at the scheduled frame of the sound, so the picture can show a spark at the time of the sound (7.7).

## 5. Fire director

### 5.1 Principle

`fireDirector(slice, fromSec, durSec) → FireTimelineChunk` is a pure, stateless function of the slice and the time range, like the rain `director`. Two calls with overlapping ranges agree on the overlap to the quantisation step. No ODE is integrated from t = 0; lifecycle curves are closed-form per cycle, and the one filter that needs history (heat lag) is warmed up over a fixed 600 s window ending at `fromSec`.

The slice carries only what shapes the lifecycle: `seed`, `life.mode`, `life.start`, `life.arcMin`, `life.logs`, `life.collapse`, `life.sleepMin`, `fire.size`, `fuel.logSize`, `fuel.moisture`, `foley.*` levels, `fire.housing`. `fireSliceHash` hashes exactly these. Changing any other parameter changes no chunk.

### 5.2 Chunk format

```ts
type FireTimelineChunk = {
  v: 1; kind: "fire";
  fv: number;                       // FIRE_DIRECTOR_VERSION, starts at 1; independent of DIRECTOR_VERSION (3)
  sliceHash: string; seed: number;
  t0: number; t1: number;           // scene seconds, 300 s chunks
  curves: { burn?: Curve; heat?: Curve; mass?: Curve; gust?: Curve; draft?: Curve; };  // [t, value] points, 1 Hz, value quantised to 0.005
  events: FireDirectorEvent[];      // ordered by t
};
type FireDirectorEvent =
  | { t: number; kind: "logAdded"; size: number }
  | { t: number; kind: "collapse"; strength: number }
  | { t: number; kind: "poker" }
  | { t: number; kind: "flare"; strength: number; dur: number }
  | { t: number; kind: "ignite" }
  | { t: number; kind: "kettle"; bout: [heat: number, boil: number, whistle: number, cool: number] }
  | { t: number; kind: "purr"; dur: number }
  | { t: number; kind: "steam" };
```

`kind: "fire"` distinguishes it from rain chunks (which have no `kind` and `v: 1`); the engine routes by `kind`. `fv` mismatch between a stored timeline and the code is handled like `dv`: the stored chunk is discarded and regenerated (never trusted across versions).

### 5.3 Curves

All curves are values in 0..1. `burn` = flame intensity `I` the engine uses; `heat` = `H`, a first-order lag of `I` with τ_H = 20–120 s (larger with `size` and `mass`), warmed up over 600 s of history in the chunk; `mass` = fuel remaining; `gust` = flame puff envelope (director-level, slower than the engine's gust LFO); `draft` = chimney draw, `0.3 + 0.7·burn` low-passed.

**Cycle model (`tended`).** The scene clock is divided into cycles of `P = life.arcMin · 60` s. Cycle `k` covers `[k·P, (k+1)·P)`; its parameters come from `hash(seed, 0x60, k)`: peak `Ipeak ∈ [0.75, 1.0]`, steady level `Isteady ∈ [0.5, 0.8]`, burn-down depth `1 − (0.4 + 0.5·(1 − life.logs))`, and the opening event (`logAdded` with probability `0.3 + 0.7·life.logs`, otherwise `poker` relight). Phase `φ = (t − kP)/P`:

| φ | Phase | `burn` |
|---|---|---|
| 0–0.12 | growing | smoothstep from the previous cycle's end level (computed from cycle `k−1`'s parameters, closed form) to `Ipeak` |
| 0.12–0.28 | roaring | `Ipeak → Isteady` (exponential) |
| 0.28–0.70 | steady | `Isteady` with slow drift (value-noise ±0.06, period 3–8 min) |
| 0.70–0.90 | burn-down | `Isteady → depth` (smooth); collapse hazard rises |
| 0.90–1.0 | embers | `depth → depth·0.9`, rare ticks, tiny flame |

`life.start = kindle` replaces the first 0–0.12 of cycle 0 by a kindle: `burn` rises 0.2 → 0.6 over 30 s–3 min (scaled by size and moisture; damp fuel kindles slower) with many tiny ticks and an `ignite` event (gas ignition for gas). `life.start = embers` begins cycle 0 at φ = 0.9. `life.start = burning` begins at φ = 0.4.

**`steady`**: `burn` is constant at `Isteady` (from the seed) with only the drift term; settle (small collapse) events at a low hazard; no logs added.

**`sleep`**: `burn(t) = I0 · exp(−t/τ_s)` with floor `0.08`, where `I0` is the current user intensity and `τ_s = life.sleepMin · 60 / ln(I0/0.08)`, so the floor is reached at `life.sleepMin`. A rare residual tick (0.3/s) remains at the floor; stove cooling ticks follow `heat`. Collapse hazard during sleep follows the burn-down rule. The end-of-night fade-out is the existing sleep timer (`/stream/:id?sleepMin=` and the client sleep control), which fades the whole mix; the fire does not fade itself.

**Fuel mass `m`.** Within cycle `k`, `m(φ) = m_k0 · (1 − 0.85·φ^1.2)`, `m_k0 = min(1, m_{k−1,end} + logMass)` after a log, otherwise `m_{k−1,end} + 0.1`. It drives the number of visible logs and the glow of the bed; it is not integrated across cycles beyond the closed-form predecessor.

### 5.4 Events

All events are generated per 60 s bin from `hash(seed, 0x60 + type, bin, i)` and quantised to 1 ms.

| Event | Rule |
|---|---|
| `logAdded` | at φ = 0 if the cycle opens with a log; `size` from `fuel.logSize`; engine plays thump + clink + cluster, `burn` jumps (already in the curve) |
| `collapse` | Poisson hazard: `1/900 s⁻¹` in steady rising to `1/60 s⁻¹` at φ = 0.9 (scaled by `life.collapse`); `strength` from the truncated power-law tail; engine: thump + 20–60 tick cluster + a spark burst for the picture |
| `poker` | when `foley.poker > 0`: mean gap 4–10 min (`1 / foley.poker`-scaled), not in embers; adds a 10–30 s intensity spike to `burn` (the spike is in the curve, not applied by the engine) |
| `flare` | when the `gust` curve crosses 0.8 upward: strength and duration from the curve; engine: roar swell + bright pop; picture: flame surge |
| `ignite` | cycle 0 with `kindle`, or gas lighting |
| `kettle` | when `foley.kettle > 0`: bouts about every 8–15 min: heat 60–150 s, boil 40–120 s, whistle 20–60 s, cool 60–120 s, not in embers |
| `purr` | when `foley.purr > 0`: bouts of 20–120 s about every 5–12 min |
| `steam` | `sauna` housing: a water-on-stones event every 3–8 min, with a burst of iron ticks |

### 5.5 Lifecycle diagram

![fp-director-states](images/fireplace/fp-director-states.svg)
*Figure 5. Fire lifecycle (tended and sleep)*

> [!note]- Mermaid source for fp-director-states ([SVG](images/fireplace/fp-director-states.svg))
> ```text
> stateDiagram-v2
>   [*] --> Kindling: start=kindle
>   [*] --> Steady: start=burning
>   [*] --> Embers: start=embers
>   Kindling --> Growing: 30 s to 3 min
>   Growing --> Roaring
>   Roaring --> Steady
>   Steady --> BurnDown: phase 0.7 of cycle
>   BurnDown --> Embers: phase 0.9
>   BurnDown --> BurnDown: collapse (hazard rises)
>   Steady --> Steady: settle events
>   Embers --> Growing: logAdded (cycle end, life.logs)
>   BurnDown --> Growing: logAdded early
>   Steady --> SleepDown: mode=sleep
>   SleepDown --> Embers: I decays to floor
>   Embers --> Out: sleep ends, stove cools
>   Out --> [*]
> ```

### 5.6 Where it runs

- **Client:** `apps/web/src/audio/fireTimeline.ts` calls `fireDirector` locally (chunks are cheap; F2 acceptance: ≤ 2 ms for a 300 s chunk) and pushes `FireTimelineChunk`s to the worklet, one ahead, the same lead as the rain `Timeline` (CHUNK_SECONDS 300, LEAD 60).
- **Server (stream):** `SceneRenderer` calls the same function directly.
- **No remote route.** The rain `RemoteTimeline` exists to let the server be the single source of truth. For fire the function is identical on both sides and tested for it (golden chunk hashes), so no `/api/director/fire-timeline` is added in this release. If a later measurement shows chunk generation is slow on phones, a route with the same 409 `fire_director_version` contract can be added.
- **Mid-run join:** chunk `t0 = k·300`, any range; a listener joining the stream hears the broadcast's current clock; a local player starting at `startSec = s` renders exactly what a player that started at 0 renders at `s` (test with `s = 3600`).
- **Mixed and fire-only scenes:** the rain director and the fire director run side by side. A fire-only mix still gets rain chunks (`shared.director` is the source of the wind gust curve); the thunder and rain layers simply are not there to use them. They do not read each other's curves; the only shared quantity is the wind voice's *rendered* gust envelope (4.3), which the engine hands to the flue.

## 6. Server

### 6.1 Flag and capabilities

`FIRE_ENABLED` is read by `parseConfig` (`apps/server/src/config.ts`, default `0`; like `ALEXA_ENABLED` and `STREAM_OPUS` it accepts only `0` or `1` and throws on anything else; `parseConfig` always returns `fire: boolean` and `maxRenderUnits: number`). A new route exposes the capabilities to the client: **`GET /api/config` → `{ fire: boolean, layers: ["rain"] | ["rain","fire"], sceneVersions: [1] | [1,2] }`**, `Cache-Control: no-store`, no CSRF requirement (GET). There is no config route today (the client learns from `/api/llm/status` and probes), so this is new. The client fetches it once on start (and falls back to `fire: false` on any failure). The flag also gates: v2 scenes with a fire layer in `POST /api/scenes` (400 `feature_disabled`), `GET /api/presets` (fire and mix presets are omitted), the stream route for a fire scene (404 `not_found`, as an unknown id), `/api/nl` fire output (the schema omits the fire layer), and the Alexa fire preset names (not served).

`/healthz` also reports `{ fire: boolean }` (`version` is read from `apps/server/package.json`: 1.1.0).

### 6.2 Routes

| Route | Change |
|---|---|
| `POST /api/scenes` | accepts v1 or v2 (2.6); body ≤ 16 KiB; canonical ≤ 8192; rate limit 20/h/IP unchanged (it counts every save) |
| `GET /api/scenes/:id` | returns v1 or v2 as stored |
| `GET /api/presets` | returns `listPresets()` entries (`kind`, `layers`) when the flag is on; when off, exactly today's payload |
| `GET /api/config` | new |
| `/stream/:id` | decodes any scene; layered render (6.3); `t`, `seed`, `sleepMin`, `f` unchanged |
| `/api/director/timeline` | unchanged: the body is `{slice, dv, fromSec, durSec}`, it never sees a scene, and the `director_version` 409 is untouched. A fire-only mix still calls it for the wind gust curve |
| `/api/nl` | 6.5 |
| `/s/:id` | page meta describes layers |
| `/alexa` | 6.6 |

### 6.3 Stream renderer and capacity

`SceneRenderer` builds one `Engine` per broadcast with `setMix(scene)` and pushes both timelines (rain chunks via the existing path, fire chunks from `fireDirector`). The broadcast key stays `${id}:${seed}` (the id already identifies v1 or v2 content).

**Cost-weighted capacity.** `renderCost(mix) = (rain unmuted ? 1 : 0) + (fire unmuted ? FIRE_COST : 0)`, where `FIRE_COST` is a measured constant in `packages/scene/src/fire/cost.ts` (≤ 1.0, set in F10 from the F1 bench; start at 1.0). The server keeps a sum of active broadcast costs against `MAX_RENDER_UNITS` (new env var). `MAX_RENDERS` stays: when `MAX_RENDER_UNITS` is unset the effective value is `MAX_RENDERS`, whatever production has set, and a rain-only broadcast costs exactly 1 unit, so a flag-off server behaves exactly as today (test). F26b sets `MAX_RENDER_UNITS` after the load test (F25). A join that would push the sum over the limit gets 503 `at_capacity` with `Retry-After: 30`, as today. Listeners per broadcast, per-IP listeners (4) and the ring buffer (about 4 s) are unchanged. Idle broadcasts are torn down as today. A muted layer is not rendered (its cost is 0).

### 6.4 Storage

Section 2.6. Additionally: `scenes.schema_v` records 2 for fire scenes; the `ROW_CAP` 200000 and the rate limit do not change.

### 6.5 Natural-language route

- `nl/llm-schema.ts` is derived from `PARAMS`; it gains the fire groups when the flag is on. The LLM output schema becomes `{ rain?: RainLayer, fire?: FireLayer, shared, name, notes }` with required fields inside each present layer, as today (all fields required, the strict-JSON-schema constraint of the providers). When the flag is off the schema is the v1 schema, unchanged.
- `nl/prompt.ts` system text is edited by hand: it describes layers, says that a fire type is a point in axes, lists the housing, fuel, species and room choices, and states the physical constraints ("a stove has a door; gas has no crackle; an outdoor fire has no walls; candle size is 0"). Few-shot examples: the 4 existing rain examples stay; two fire examples (`fire/wood-stove`, `mix/hearth-rain`) are added when the flag is on.
- `nl/parse.ts`: `clampMix` after parse; the 8 KB cap stays; an output with a fire layer when the flag is off drops that layer and adds a note.
- "Surprise me": client-side `generateFire(seed)`; it does not call the LLM.

### 6.6 Alexa

`alexa/vocabulary.ts` `names` is typed against `PRESETS` (rain ids, unchanged); fire and mix presets are added to a second record `fireNames` typed against `FIRE_PRESETS` and `MIX_PRESETS` (compile error when one is missing). A slot value is the preset id with `/` replaced by `-` (`fire/wood-hearth` → `fire-wood-hearth`); served only when `FIRE_ENABLED=1` and `ALEXA_ENABLED=1`. The three interaction-model JSONs (en-US, en-GB, pt-BR) get the new slot values in a generated file (`alexa/models/*.json` is regenerated by a script and checked in; the skill is not republished in this release, so the new names reach users only after the owner updates the skill, see `alexa/README.md`). Alexa stays off the critical path.

## 7. Frontend

### 7.1 Principles

- **The scene is the interface.** The fire fills the screen; controls are glass panels over it and are lit by it (the panel border and highlights take the flame's light colour and flicker through one CSS variable, `--fire-light`, updated by the renderer at 4 Hz).
- **The fire lights a room.** The rain scene scored 5–6/10 because it was one effect on a blank background. The fire is the light source; most of the picture is what it lights (7.4).
- **Phone first.** Portrait phone layout is designed first (F14), then desktop.
- **Rain-only users see no change** while the flag is off, and almost none after: the rain scene's pixels are identical at a fixed seed and time (7.5).

### 7.2 Controls and disclosure

Each parameter has a `level` (3.1). The panel shows the Simple view by default; an "Advanced" toggle on each tab reveals the rest, and the choice is remembered per layer in prefs.

| Simple view for the fire layer | Control |
|---|---|
| Housing | chip row with small procedurally drawn stills (generated once at startup, static) |
| Fuel | four chips (Wood, Coal, Gas, Electric); the blend sliders live in Advanced |
| Intensity | vertical "thermometer" slider on the side of the picture |
| Size, Distance | sliders; dragging the fire vertically changes distance and pinching changes size, with keyboard and slider equivalents |
| Crackle, Dampness | sliders (Dampness only when wood fraction > 0.1) |
| Room | four chips |
| Lifecycle | `tended / steady / sleep` and the sleep timer; a scrubber draws the director's real burn curve for the next hours (from `fireDirector`) |
| Foley | five toggles (poker, kettle, clock, cat, night) |
| Surprise me | seeded `generateFire` |

Rain keeps its tabs (Rain, Surfaces, Thunder, Wind, Environment, Director). Fire tabs: **Fire** (housing, size, intensity, distance), **Fuel**, **Sound** (the `burn` group and `flue`), **Stove** (when applicable), **Room**, **Life**, **Foley**, **Look**. Parameters not applicable to the current housing or fuel are hidden (3.6). `ui/groups.ts` `layout` gets the fire groups; unknown groups still fall back to "Advanced".

### 7.3 Changes to existing UI files

| File | Change |
|---|---|
| `state/store.ts` | `tab` stays a string; adds `layers` state `{rain, fire}` with `gain`, `mute`, `solo` (UI only), `composeMix`/`splitMix` at the persistence and network boundaries, `capabilities` from `/api/config`, `advanced` per layer |
| `state/persist.ts`, `state/mixes.ts` | 2.6 |
| `ui/GlassPanel.tsx` (421 lines) | Tabs come from a registry (`ui/tabs.ts`) instead of the inline list; the layer strip sits above the tabs |
| `ui/PresetCarousel.tsx` | Filter chips All / Rain / Fire / Mixes; reads `listPresets()` |
| `ui/PromptBar.tsx` | Example chips include fire; the request carries the current layers so the model can edit, not only create |
| `ui/SceneArt.tsx` | Fire and mix covers (procedural, drawn from the preset's params) |
| `ui/MixesSheet.tsx`, `ui/ShareSheet.tsx` | Layer labels ("Hearth + rain"); share text |
| `ui/Onboarding.tsx` | One added line about layers; no extra step |
| `App.tsx` | Keys: `f` mutes the fire layer, `r` the rain layer (existing keys Space, h, Escape, t, m, [, ] unchanged); `[`/`]` step through presets of the current kind |
| `audio/EngineHost.ts`, `audio/worklet.ts` | New messages `mix`, `layer`, `fireParams`, `fireTimeline`; `fireEvents` drained at 30 Hz next to the rain events; worklet constructs the engine with the mix |
| `visuals/Stage.tsx`, `visuals/params.ts` | `Stage` selects `RainGlass`, `FireScene`, or both (7.5); `fromMix` extends `fromScene` |

### 7.4 Fire renderer

New directory `apps/web/src/visuals/fire/`:

| Path | What |
|---|---|
| `index.ts` | `createFireScene(canvas, opts): FireScene` with the same shape as `RainGlass` (`setParams`, `event`, `setQuality`, `stats`, `pause`, `resume`, `resize`, `destroy`) plus `setWindow(rain: RainGlass | null)` |
| `params.ts` | `fireParams`: the pure mapping from `fire.*`, `fuel.*`, `room.*`, `look.*` and the director curves to uniforms (unit-tested like `visuals/params.ts`) |
| `scene.ts` | Pass orchestration, resources, resize, context loss and restore (rebuild the generated noise texture) |
| `shaders/*.glsl` | `room`, `log`, `flame`, `smoke`, `particles`, `fire-composite`, `haze` (no Shadertoy code is copied; the techniques are analytic: domain-warped fbm, SDFs, curl noise, blackbody-seeded ramp) |
| `types/*.ts` | One module per housing: composition, camera, light, flame model choice, log or coal bed, surround |
| `rooms/*.ts` | `living`, `cabin`, `hall`, `outdoors`: procedural layers and reflectance |
| `events.ts` | `FireEngineEvent` → visual responses (7.7) |
| `fallback.ts` | no-WebGL2 path (7.8) |
| `registry.ts` | housing → module and room → module maps (additive one-line edits per job) |

**Passes** (one canvas, RGBA8 targets only; the scene is stored at quarter exposure as the rain scene does):

1. **Room** (half-res): 2D-SDF room, stones/brick/wood as procedural height with a normal, one flame light (position wobble, inverse-square-ish falloff, colour redder with distance), soft shadows with 8–12 steps (tier 2) or none (tier 1).
2. **Log / coal** (half-res, cached; updated at 4–8 Hz and on events): SDF logs with bark noise and a Voronoi crack mask × ember heat → blackbody-seeded ramp. A small RGBA8 heat target (R heat, G char, B ash) is the lifecycle's state in the picture.
3. **Flame** (half or quarter res): domain-warped fbm in a bounding box per flame source, rotated octaves, height-dependent compression, hand-tuned ramp seeded from blackbody values (a pure blackbody is too white). Gas: two emission layers (blue near the burner, yellow soot tips). Tier 2 hero flames may use a 12–16-step raymarch inside the box.
4. **Smoke** (half-res): one fbm layer lit from below (tier 2 adds a second).
5. **Particles** (full-res, stateless instanced quads): position is a closed form of (birth time, seed, params) in the vertex shader. Embers drift on curl noise with buoyancy and drag; sparks are ballistic streaks, hot to dark. Event bursts push birth times. No transform feedback and no float targets.
6. **Composite**: room + logs + flame + smoke + particles; heat-haze UV offset (≤ 3 px at 1080p) re-reads what is behind the flame.
7. **Bloom** (the existing chain) with Karis-style `1/(1+luma)` weighting on the first downsample, to keep sparks from flickering as fireflies; **finish** (existing composite, grade tuned for warm accents: the ACES-like curve already pushes over-exposed oranges to yellow-white), grain with the existing triangular dither against banding.
8. **Rain window** (optional): 7.5.

**Depth.** At least four planes with distinct blur and brightness: a foreground silhouette (armchair back, kettle, boots, stone edge; ≈5 % of the frame, out of focus), the fire plane (sharp), the back wall (lit, soft), and atmosphere (smoke, haze). DoF is faked with authored blur radii per layer (the room drawn from a lower mip), and bokeh sparks beyond the focal plane; no gather DoF. About 70 % of the frame stays under about 15 % luminance; the brightest point sits on a third line, never dead centre.

**Compositions** (hero first). `fire.housing` selects the module; `nearestPreset` and `fire.distance` choose the camera. Camera distance: close = macro, shallow DoF, bokeh embers in the foreground; mid = the whole fireplace; far = a room with the fire as a small hot spot and a large lit floor and wall.

| Housing | Composition and light | Signature |
|---|---|---|
| **hearth** (hero, F19) | Low, slightly off-centre camera; stone arch in the upper third, fire on the lower-third line, a hearth ledge in the foreground; flames lick up the back wall. Strong warm key from below, rim on the stones, mantel underside lit, soot above the opening | orange-yellow flames, red-black embers, charcoal stone with warm mortar highlights, smoke up the flue, embers rolling off logs |
| **stove** (F22) | Frontal, slightly low; the stove is a dark mass, the glass the viewport. Light is contained and spills from the glass onto floor and wall; glass reflects the room, soot-to-clear gradient, shimmer above the stove and pipe | black iron with a warm rim, a small bright window; door closed = intimate and high-contrast |
| **wall** with gas (F22) | Clean, symmetric, contemporary surround (slate, plaster); even steady light, little flicker | blue base fading to yellow-orange tips, regular tongues from burner ports, glowing ceramic logs, no smoke, no sparks |
| **wall** with coal | Close top-down three-quarter view of a glowing bed; light pulses slowly as a heat wave (F22) | cracked black crust with orange fissures (Voronoi), ash-white on cooling spots, little flame, haze is the motion |
| **wall** with electric (F23a) | Neat modern unit; flat uniform glow with obvious artifice | looping translucent ribbon flames, visible LED strip, pebble bed with the `look.tint` LED colours; the cheapest path |
| **camp** (F23a) | Low camera, night-sky gradient, stars, tree line, a log seat in the foreground, fire on a third; the fire is the only light (orange cone on ground and trunks, cool blue sky) | strong orange/blue contrast, sparks into the stars, smoke as a pale column lit from below |
| **pit**, **chiminea** (F23a) | Pit: ring of stones, radial light; chiminea: terracotta body, mouth and throat, directional light from the mouth, plume from the top | terracotta orange, soot-black mouth, sparks from the chimney top |
| **candle**, **torch**, **forge**, **sauna** (F23b) | Candle: dark room, one tiny very bright source with a wide soft falloff. Torch: wall bracket or stake, strong wind flutter. Forge: brick, anvil silhouette, bellows pulse. Sauna: wood walls, stove with a stone pile, steam on water-on-stones | per type |

**Rooms** (`rooms/*`): `living` (lamp silhouette, bookshelf, rug, a window), `cabin` (horizontal logs and planks: warm wood reflects the most), `hall` (large stones, tall arch, long falloff, cooler shadows), `outdoors` (sky and ground). **Palette:** key light ≈ 1400–1900 K orange; shadows desaturated cool blue-brown (≈ 8000 K ambient, very low), one accent hue.

### 7.5 Rain layered with the fire

Rain-only scenes use the existing `createRainGlass` path unchanged: at a fixed seed, time and size, a rain-only render is pixel-identical to master (screenshot test, tolerance 0).

With both layers, the room has a **window** in its back wall. The window region shows the exterior (the existing backdrop gradient, time of day and storm flashes) and the existing glass shader's drops refract it. The fire adds a warm reflection on the glass and warm out-of-focus orbs inside the drops against the cool exterior, the strongest single image in the product. Lightning flashes brighten the window and weakly the room, within the shared flash limiter (7.8). The fire-only room draws a closed window (dark pane with the room's reflection) when `room.windowOpen` is 0 and the room has one. The glass pass reads the fire scene's texture as its backdrop; both scenes share one `QualityController`.

### 7.6 Quality tiers, budgets, governor

| | Tier 1 (lite) | Tier 2 (full) | Reduced motion |
|---|---|---|---|
| Embers | 60 | 200 | 40, slower |
| Sparks (pool) | 120 | 400 | 0–20, no streaks |
| Smoke | 1 layer, quarter-res | 2 layers, half-res | 1, slower |
| Flame resolution | 0.5× of the 0.5× internal resolution | 0.5×, hero raymarch 12–16 steps | tier's |
| fbm octaves / warp levels | 3 / 1 | 5 / 2 | 3 / 1 |
| Bloom | off | 3 mips | 2 mips |
| Heat haze | off or minimal | on | off |
| Room soft shadows | off | 8–12 steps | tier's |

The tier 2 GPU target is about 16 ms. Fire auto quality starts at tier 1 for viewports up to 600 CSS px wide and tier 2 otherwise. After warmup, three consecutive one-second windows above 25 ms p95 reduce internal resolution, then particle count, shadow and light passes, haze and streaks, flame detail, and finally frame rate (30 fps). Sustained overload at the cap selects tier 0. Automatic quality only steps down. Hidden and offscreen stages stop drawing and cancel their animation callback. `highp` for the noise phase and time (the clock is passed unwrapped from a double, with float32 resolution below 8 ms through 24 h), `mediump` only for particles. Compile shaders asynchronously (`KHR_parallel_shader_compile` where present) and only the variant that is selected. No `readPixels`.

Measured (Apple M3 Max, headless Chromium, ANGLE Metal): tier 1 p95 is 16.7 to 16.8 ms in all 30 cases (15 presets × 2 viewports). A hidden tab runs 0 RAF callbacks and 0 GL draws in 10 s. Phones were not measured (section 11).

### 7.7 Audio events to picture

The engine's `FireEngineEvent`s (4.11) carry the sample `frame`. `audio/timing.ts` `frameTime(origin, frame, rate)` converts it; visuals play the response when the render clock reaches that time. Per-event randomness (position, direction, count) comes from a hash of the frame (the `bead` approach), so the same audio makes the same picture. Light pulses merge through `Flashes.add`.

| Event | Picture |
|---|---|
| `tick` | 1–6 tiny sparks and a local light blip (~80 ms) |
| `pop` | 10–40 sparks (2–3 big), flame flicker, light jump 10–20 %, a haze ripple, lit ember scatter |
| `sizzle` | steam puff, tiny dip in flame height |
| `thump`, `collapse` | log shifts over ~0.4 s, flame dips then surges, spark burst, ember bed brightens |
| `flare`, `gust` | flame surge, lean impulse |
| `log`, `poker` | log slides in or is stirred; surge and sparks |
| `ignite` | match or gas whoosh flash within limits |
| `relay` | LED ribbon changes pattern |

Latency: where `AudioContext.outputLatency` exists the visuals are delayed by it; otherwise a manual offset (−50 to +150 ms) in Settings, default 0. A visual that arrives slightly after the sound reads better than one slightly before, so the default errs late.

### 7.8 Accessibility and robustness

- **Reduced motion** (`prefers-reduced-motion`, plus an in-app override, listening for `change`): noise scroll at 30–40 %, no haze, no camera drift, 40 slow embers, no streaks and no light pops; glow and colour stay.
- **Flashes** (WCAG 2.3.1): whole-scene luminance pulses capped at 10–15 % of scene luminance, ≥ 80–100 ms rise and decay, at most 3 per second including lightning, merged. A unit test renders a 30 s pop-heavy and storm sequence and checks the frame-luminance time series for ≤ 3 general flashes per second; saturated-red pulses (R/(R+G+B) ≥ 0.8) are kept off.
- **No WebGL2:** `fallback.ts` draws a CSS scene (the room's gradient art, an animated radial glow driven by `burn`, and a few CSS ember particles). Sound is unaffected. A `visuals: off` pref hides the canvas (tier 0).
- **Context loss:** `webglcontextlost`/`restored` rebuild resources.
- **Wake lock:** the existing background-play behaviour plus a Screen Wake Lock request while playing (HTTPS, re-requested on `visibilitychange`); a "dim" mode lowers brightness for night use.
- **Contrast:** `prefers-contrast` respected; panels keep legible text against the glowing background; every control is keyboard- and screen-reader-operable; a "calm" preset exists; nothing is conveyed by the picture alone.

### 7.9 Visual rubric and gates

Every visual job ends with deterministic screenshots (fixed seed and time) produced by `tools/fire-shots.ts` (built in F16 on top of `tools/render.ts`/`preset-render.ts`) and a contact sheet of 10 frames for motion. A vision critic scores each shot 0–10 on this rubric and returns the numbers: focal-point strength, ≥ 4 depth planes, light falloff on surfaces, palette discipline, spark and motion believability, banding, "photograph of a fire or clip-art flame". Gates at checkpoints:

| Gate | After | Subject | Pass |
|---|---|---|---|
| G1 | F19 | hero hearth, with room and light | ≥ 8/10 |
| G2 | F20 | hearth and rain window | ≥ 8/10 |
| G3 | F22 | stove, gas, coal | ≥ 8/10 |
| G4 | F23a | electric, camp, pit, chiminea | ≥ 8/10 |
| G5 | F23b | candle, torch, forge, sauna, leaf, yule | ≥ 8/10 |
| G6 | F24 | all presets at phone and desktop sizes, reduced motion | ≥ 8/10 and budgets met |

After **three** rounds without reaching the gate the job ships its best result, records the score in the PR and in `/project-out/hold-please-shots/<job>/scores.md`, and the sequence continues (the rain scene's design push ended the same way at 5–6/10 against a 9/10 target). The vision critic is a heuristic: it does not replace the owner's look, which happens asynchronously from the saved screenshots and does not block the build.

## 8. Testing and verification

| Area | Test | Where |
|---|---|---|
| v1 compatibility | The nine rain presets and a set of hand-made v1 scenes (including odd names, extremes, old defaults) decode through `upgradeAnyScene`, hash to the **recorded hashes**, and `lowerToV1(liftV1(s))` equals `s` (fixtures in `tests/fixtures/scenes/*.json` from F0b, generated from master before any change) | `packages/scene` tests, F0a/F0b |
| Rain byte identity | For every rain preset and the hand-made scenes: 2 s and 10 s renders with no fire layer are **bit-identical** to the hashes recorded on master (`tests/fixtures/audio-hashes.json`), also through `setMix(liftV1(scene))`; also with a fire layer present but `mute` (after the fade; the rain component remains identical when the fire is gated off and the pair trim is 0) | `tests/audio`, F0b → F1 |
| Mix schema | `clampMix` idempotent; fuel-blend rule; dedupe; size cap worst case ≤ 6144 B; canonical v1 equals the old `canonicalSceneJSON`; v2 canonical is key-order independent | scene |
| Determinism | same seed → same PCM; different seed differs and the 1 s envelope cross-correlation < 0.3; block sizes 1, 100, 128, 1000, 4096 identical; startSec 3600 equals running from 0 | `tests/audio/fire-*.test.ts` |
| No wall-clock | `grep` gate in CI: no `Math.random`, `Date.now`, `performance.now` in `packages/engine/src/fire` and `packages/scene/src/fire` | CI script |
| Render smoke | for **every** fire preset and mix preset: 60 s render, non-silent (RMS > −60 dBFS), no NaN/Inf, peak < −1 dBFS, loudness within 4.2 bounds; runs in the CI `checks` job; F8a measures the render speed on the CI runner and sets the length so the whole file stays under 90 s: 20 s per preset, with the 60 s render kept for a nightly/manual tag | `tests/audio/fire-smoke.test.ts` |
| Random sweeps | the existing "ten minutes of random rain and surface sweeps…" test is extended with a sibling that sweeps fire params (finite, < −1 dBFS); both are known to be slow and are the repo's known CI flake, so the fire sweep is 3 minutes and tagged | `tests/audio/render.test.ts` sibling |
| Measurable audio checks | tolerance bands from the research (table below) for each fire archetype | `tools/fire-metrics.ts`, F0b harness, used in F8a and F8b |
| Director | pure and overlap-consistent; golden chunk hashes for 6 slices; cycle boundary continuity; sleep reaches its floor at `life.sleepMin`; chunk cost ≤ 2 ms per 300 s | `packages/scene/src/fire/director.test.ts` |
| Server | v2 save/get round trip; v1 rows unchanged; `feature_disabled`; `/api/config`; capacity units; `at_capacity` for a mix; NL schema; clamp of LLM output; Alexa vocabulary compile check | `apps/server` tests |
| Web | store layers; persist/mixes migration (v1 entries load); `fireParams`; picker; the rain-only screenshot is pixel-identical | `apps/web` tests |
| Visual | fixed-seed screenshot set; vision-critic gates; flash luminance series; reduced-motion shots | `tools/fire-shots.ts` |
| Load | layered stream test: `tools/load-test.ts` extended with mixes (fire-only, rain+fire); production only with `--i-know-this-hits-production` | F25 |

**Measurable audio checks** (the research's table; the thresholds are the harness bounds in `tools/fire-metrics.ts`; no field recordings were used). Render ≥ 60 s at 48 kHz and analyse before and after MP3 encode.

| Check | How | Expected |
|---|---|---|
| Spectrum tilt | Welch PSD, 30–400 Hz and 400 Hz–4 kHz | roar slope −5 to −9 dB/oct (wood); 30–200 Hz exceeds 2–8 kHz by ~10–25 dB when roar is high |
| Centroid trend | 1 s short-time centroid vs `intensity`, `crackle`, `distance`, `door` | rises with intensity and crackle, falls with distance and a closed door; Spearman ρ ≥ 0.8 over a sweep |
| Crest factor | peak/RMS over 1 s and 5 s | wood 14–26 dB; gas 6–11; electric 8–14; embers 12–22 |
| Event rate | band-pass > 1.5 kHz, envelope, peak-pick at > 12 dB over the 200 ms local median | within ±25 % of the audible scheduled rate for wood-dominant presets; `∝ intensity^1.5` |
| Amplitude distribution | log-log histogram of detected peaks | slope ≈ −2 ± 0.5 over ≥ 1.5 decades with a visible top truncation |
| Clustering | Fano factor of counts in 100 ms windows | > 1.2 wood, ≈ 1 Poisson, < 0.8 electric |
| Repetition | autocorrelation of the 1–50 Hz envelope and event timing, lags 0.1–60 s with ≥5 s overlap (previously 1 s); cross-correlation of any two 5 s windows | no secondary peak > 0.3 (except clock and kettle); window cross-correlation < 0.2 |
| Lapping | 20–200 Hz envelope | modulation at 0.5–6 Hz, depth ≥ 3 dB |
| Distance | energy at 1 m vs 8 m | −16 to −20 dB, centroid down, event rate down |
| Indoor fire bus transfer | constant input, 1 m vs 10 m | direct attenuation 17 → 26.76 dB to meet the mixed 1–8 m target. Wet/direct rise for the low roar +15 → −1.38 dB to keep narrow room peaks below 6 dB. Upper buses retain the +15 dB rise |
| MP3 | encode at 128 kbps, compare with the PCM | crest within 2 dB, event count within 15 % |
| Lifecycle | sleep render over time | event rate and centroid non-increasing, ends at the embers floor |
| Stove | door closed vs open | energy above 2 kHz down ≥ 6 dB, body resonances at 80–1200 Hz present |
| Sanity | DC, NaN, silence | \|DC\| < 1e-3, no NaN/Inf, no digital silence > 0.5 s |

Loudness stability: on the wood hearth, the 40 s frozen-director loudness range is 1.51 LU with the gust gain at unity and a slow-drift depth of 0.045; puff depth stays 0.15 to 0.60 so the lapping check (≥ 3 dB) holds. The repetition score uses a 5 s overlap, so a 60 s clip grades through 55 s. The peak limit is 0.3.

Crackle levels: primary event amplitudes span 36 dB (`eventAmplitude`); `FIRE_EVENT_TRIM` is 2.4 and `FIRE_THUMP_TRIM` 0.12; the roar upper branch gain is 0.19 and `FIRE_BED_TRIM` 0.18. On the 60 s wood hearth the muted ≥ 1.5 kHz median is −44.4 dBFS and the median isolated crackle sits +15.9 dB above that bed. The isolated event-bus guard is +7.04 dBFS, 5 dB below the fire mixer's ±4 bound (measured peak +7.00 dBFS). Compressing individual voices would reduce the full-mix hearth amplitude span to 1.05 decades against the 1.5-decade target, so voices are linear.

`FIRE_STOVE_TRIM` is 0.68 (seeded body-to-bed ratio −12.32 dB against the −18..−12 dB target). Yule-log layer gain is +0.15 dB (20 s smoke median −21.87 LUFS). Torch roar is 1 and its layer gain −2.5 dB (tended 4× bandlimited peak −1.39 dBFS).

The wood count reference changed from all scheduled onsets to audible scheduled onsets. The latter must exceed the crackle-muted render’s local median by 12 dB in the ≥1.5 kHz full-minus-muted carrier within 10 ms of the onset or before the next onset. The full-mix detector retains peaks where crackle contributes more than the muted carrier at the peak sample. This excludes background transients such as the campfire’s 1,077 muted detections in 60 s. The tolerance stays at ±25%, with at least one audible onset required. The raw full-mix count against all scheduled onsets remains in the report.

Fire streams stay at 128 kbps MP3; 160 kbps was not measured.

**Evidence conventions** (playbook): WAV excerpts, spectrograms and metric tables in `/project-out/hold-please-audio/<job>/`; screenshots, contact sheets and score tables in `/project-out/hold-please-shots/<job>/`. Every audio job's PR ends with a listening gate: "Listening gate (async, does not block merge): <what to listen to and what to listen for>". The owner's listening is asynchronous and never stops the build.

## 9. Build plan

Thirty-two jobs in seven waves. Each is about a day of agent work and one PR; each PR is a worktree on its own branch off master, squash-merged after green CI and a review (CodeRabbit via the `coding` subagent, or the manual review fallback while its quota is out), with no `Co-Authored-By`, following the playbook (`/project-out/hold-please-playbook.md`: fix rounds capped at three; after three the job is parked, reported blocked, and nothing is force-merged). The table's columns differ from design §15 (`Job | Scope | Depends on | Acceptance criteria`) by design: the build agents need the **owned files** column to avoid conflicts, and "deliverables" says what to produce. Job ids use `F` so they never clash with design.md's `J`.

![fp-waves](images/fireplace/fp-waves.svg)
*Figure 6. Waves and dependencies*

> [!note]- Mermaid source for fp-waves ([SVG](images/fireplace/fp-waves.svg))
> ```text
> flowchart LR
>   subgraph W0
>     F0b["F0b fixtures + metrics"]
>     F0a["F0a schema + mix"]
>   end
>   subgraph W1
>     F1["F1 engine mixer"]
>     F2["F2 director"]
>     F9["F9 server storage"]
>     F12["F12 web state"]
>     F14["F14 UI design"]
>     F16["F16 visual scaffold"]
>   end
>   subgraph W2
>     F3["F3 bed"]
>     F4["F4 crackle"]
>     F7["F7 foley"]
>     F10["F10 stream + capacity"]
>     F11["F11 NL + Alexa"]
>     F13["F13 web audio"]
>     F17["F17 room + light"]
>     F18["F18 flame + logs"]
>   end
>   subgraph W3
>     F5["F5 gas coal electric"]
>     F6["F6 stove flue"]
>     F15a["F15a layers UI"]
>     F19["F19 hero G1"]
>   end
>   subgraph W4
>     F8a["F8a measure + CI"]
>     F15b["F15b fire controls"]
>     F20["F20 rain window G2"]
>     F21["F21 event sync"]
>     F22["F22 stove gas coal G3"]
>     F23a["F23a types A G4"]
>     F23b["F23b types B G5"]
>   end
>   subgraph W5
>     F8b["F8b calibration"]
>     F24["F24 a11y + perf G6"]
>     F25["F25 load + e2e"]
>   end
>   subgraph W6
>     F26a["F26a release v1.1.0"]
>     F26b["F26b switch on"]
>   end
>   F0a --> F1 & F2 & F9 & F12 & F14 & F16
>   F0b --> F0a
>   F0b --> F1
>   F1 --> F3 & F4 & F7 & F13
>   F2 --> F10 & F13
>   F9 --> F10 & F11
>   F1 --> F10
>   F12 --> F13
>   F16 --> F17 & F18
>   F4 --> F5 & F6
>   F12 & F13 & F14 --> F15a
>   F17 & F18 --> F19
>   F2 & F3 & F4 & F5 & F6 & F7 --> F8a
>   F15a --> F15b
>   F19 --> F20 & F22 & F23a & F23b & F21
>   F13 & F4 --> F21
>   F15b & F20 & F21 & F22 & F23a & F23b --> F24
>   F8a & F10 & F13 --> F25
>   F8b & F11 & F24 & F25 --> F26a
>   F26a --> F26b
>   F8a --> F8b
> ```

Split points if a job overruns (two fix rounds used): F19 into hearth composition and lifecycle picture; F24 into accessibility and performance; F15b into controls and scrubber/sleep; F1 into mixer plumbing and distance/housing.

**Ownership rule.** A job edits only the files it owns. Shared files may be touched by later jobs only in a **small additive PR** (one line in a registry, one exported name) marked "shared edit" in the title and reviewed first. The shared files are: `packages/scene/src/index.ts` and `fire/index.ts` (F0a owns them; later additive exports only), `packages/engine/src/fire/registry.ts` and `fire/trims.ts` (F1 creates both and every component stub; later jobs replace stub contents and never edit the registry; F8b owns trim values), `apps/web/src/visuals/fire/registry.ts` (F16 creates it with stub housings and rooms; F17–F23b replace stubs), `apps/web/src/ui/tabs.ts` (F15a creates it with stubs; F15b replaces them). No later job edits a registry file. `engine.ts` is edited only by F1. The `FIRE_PARAMS` table is frozen after F0a; a change needs an F0a-owner PR.

### 9.1 Jobs

| Job | Deliverables | Depends on | Acceptance criteria | Owned files |
|---|---|---|---|---|
| **F0a** Scene v2 and fire schema | `MixSchema`, `liftV1`/`lowerToV1`, `composeMix`/`splitMix`, `clampMix`, `upgradeAnyScene`, `canonicalMixJSON`, `hashMix`, `renderCost` with `fire/cost.ts` (`FIRE_COST = 1.0`, confirmed by F25); `FIRE_PARAMS` (42 params, frozen); `LAYER_TYPES`; `FIRE_PRESETS`/`MIX_PRESETS` ids with first values; `listPresets`; `generateFire`; `derive.ts`; `fire/index.ts`; `FireTimelineChunk` and `FIRE_DIRECTOR_VERSION` types; `Metadata.level` (the only change to the v1 table) | F0b (merge order: F0a may be written in parallel and merges after F0b) | Unit tests in section 8 (schema, hashes: the nine presets' canonical JSON and hashes equal the F0b fixtures; no change to `PARAMS.env.space`); `bun run lint`, `typecheck`, `test` green; `FIRE_PARAMS` table in the PR matches section 3; size cap test | `packages/scene/src/{layers,mix}.ts`, `packages/scene/src/fire/{params,presets,generate,derive,chunk,cost,index}.ts`, `packages/scene/src/index.ts` (additive), `packages/scene/src/params.ts` (the `level` metadata item only) |
| **F0b** Fixtures and metrics harness | Fixtures from **master** (`tests/fixtures/scenes/*.json`, `tests/fixtures/audio-hashes.json`: 2 s and 10 s PCM hashes per rain preset), the loudness reference table, the rain cost bench (`rainUnit`, `tools/rain-unit.ts`), `tools/fire-metrics.ts` (the section-8 checks as functions with a CLI), `scripts/check-no-wallclock.sh` wired into the CI `checks` job (it passes while the fire directories do not exist yet) | – | Fixtures generated on master 7cf0ef3 and committed; metrics harness unit-tested on synthetic signals (white, pink, impulse train, Poisson, regular); `rainUnit` recorded with three runs and the machine description | `tests/fixtures/**`, `tools/{rain-unit,fire-metrics}.ts`, `tests/audio/fire-metrics.test.ts`, `scripts/check-no-wallclock.sh`, `.github/workflows/ci.yml` (one additive step) |
| **F1** Engine mixer and fire shell | `Engine.setMix`, `setLayer`, `setFireParams`, `pushFireTimeline`, `drainFireEvents`; `FireVoice` shell with a **stub bed** (filtered noise) to prove the chain: gust input, distance, housing blend, `FireEventRing`, the `FireEngineEvent` type; `registry.ts` plus **pre-created stub files** for every later component (`bed,gust,crackle,voices,candidates,species,gas,coal,electric,candle,stove,flue,modal,foley/index`), each exporting a no-op component already registered, so F3–F7 only replace file contents and never edit the registry; `trims.ts` (all fire trim constants); gates; pair trim; `cabin` and `hall` reverb rows; `tools/fire-bench.ts`; `HP_DEBUG_FINITE` | F0a, F0b | **Rain byte identity** vs F0b hashes, with and without a muted fire layer; fire-only render non-silent and finite; partial-block invariance (1, 100, 128, 1000, 4096); no allocation (heap test); shell excluding the bed ≤ 0.05 `rainUnit`; `cabin`/`hall` RT60 within ±25 % of 0.35 s and 2.2 s and the old spaces' impulse responses unchanged. Listening gate: a fire-only render is a steady noise roar at distances 1, 5 and 20 m. | `packages/engine/src/engine.ts`, `packages/engine/src/fire/*` (all stubs), `reverb.ts` (table rows), `packages/engine/src/index.ts`, `tools/fire-bench.ts`, tests |
| **F2** Fire director | `fireDirector`, chunk, cycle, `tended/steady/sleep`, events, `fireSliceHash`, `FIRE_DIRECTOR_VERSION` 1; golden hashes | F0a | Pure and overlap-consistent; boundary continuity; sleep floor at `life.sleepMin` ±1 %; ≤ 2 ms per 300 s chunk; `startSec` 3600 equals the run from 0; event rates within 20 % of 5.4 | `packages/scene/src/fire/director.ts` and test |
| **F3** Bed | Roar, lapping, hiss, gust drift, wood and moisture shaping of the bed; fire-only loudness trim for the bed | F1 | Spectral tilt −5 to −9 dB/oct; lapping modulation depth ≥ 3 dB at 0.5–6 Hz; bed alone −24..−18 LUFS at defaults; roar, lapping, hiss and gust ≤ 0.30 `rainUnit`; evidence in `hold-please-audio/F3/`. Listening gate: a bed with `crackle` 0 should read as a fire roar, not static or a fan. | `packages/engine/src/fire/{bed,gust}.ts`, tests |
| **F4** Crackle | Candidate streams, thinning, power-law amplitudes, clusters, 24-voice pool, tick/pop/sizzle/thump voices, stereo/ITD, event masking, `FireEngineEvent` emission | F1 | Amplitude slope −2 ± 0.5 over ≥ 1.5 decades; Fano > 1.2; rate within ±25 % of scheduled and `∝ intensity^1.5`; changing `burn.crackle` keeps candidate positions fixed (test); voices ≤ 24 with faded steal; no allocation; ≤ 0.2 `rainUnit` for the event system; evidence. Listening gate: wet vs dry wood, pine vs oak. | `packages/engine/src/fire/{crackle,voices,candidates,species}.ts`, tests |
| **F5** Gas, coal, electric, candle | The three fuel models, ignition whoosh, relay, blend with wood | F1, F4 | Gas: crest 6–11 dB, hiss band present, crackle gated off; coal: glassy ticks Q ≥ 50; electric: Fano < 0.8, hum partials at 100/200/300 Hz; every blend point of `gas+coal+electric` finite; gas, coal, electric and candle together ≤ 0.15 `rainUnit`; the candle flame model sounds like a quiet flicker (no whoosh); evidence. Listening gate: gas vs electric should be unmistakable. | `packages/engine/src/fire/{gas,coal,electric,candle}.ts`, tests |
| **F6** Stove and flue | Modal bank, door blend, thermal ticks that continue in embers, intake whoosh, flue resonators and moan, chiminea cavity, sauna and forge colour | F1, F4 | Door closed vs open: > 2 kHz energy down ≥ 6 dB, body modes 80–1200 Hz present; flue resonances at `(2n−1)c/4L` within 3 %; moan follows the wind voice's gust; modal bank costs 0 when silent; stove, modal and flue ≤ 0.20 `rainUnit`; evidence. Listening gate: closed stove with wind, L = 4 m and 8 m. | `packages/engine/src/fire/{stove,flue,modal}.ts`, tests |
| **F7** Foley | Kettle, clock, purr, poker, night, sauna steam; consumption of the director events | F1 | Each voice finite and bounded; clock tick spacing 1 s ± 0.3 %; purr fundamental 21–27 Hz with harmonics; kettle ramps; total foley ≤ 0.10 `rainUnit`; evidence. Listening gate: each foley alone at 0.5. | `packages/engine/src/fire/foley/*.ts`, tests |
| **F8a** Audio measurement and CI | Per-component and total CPU against the caps (4.9) for every preset and an everything-on scene; CI render smoke over all fire and mix presets; the fire random-sweep test; MP3 check (spectrum guard, 4.4); loudness table via `tests/audio/loudness.ts` | F2, F3, F4, F5, F6, F7 | Fire ≤ 1.0 `rainUnit`, rain+fire ≤ 2.0 (three runs, in the PR); smoke test green in CI inside its time budget; section 8 audio checks run for every archetype and the results are written into the PR (failures become F8b tasks, not edits here) | `tests/audio/fire-*.test.ts`, `tools/fire-metrics.ts` (additive), `/project-out` evidence |
| **F8b** Audio calibration | Tune every preset and the trims against the section 4.2 targets: `FIRE_PRESETS` values, `PAIR_TRIM_DB`, the component trims in `trims.ts`; field recordings are used only for measurement **if the owner provides them** under `/project-out/fireplace/recordings/` (none exist today, there is no sourcing path); without them the harness bounds are the only gate and the PR says so | F8a | Section 4.2 targets for **every** fire and mix preset; section 8 checks pass | `packages/scene/src/fire/presets.ts`, `packages/engine/src/fire/trims.ts`, `packages/engine/src/gain-staging.ts` (additive constants) |
| **F9** Server storage and flag | `FIRE_ENABLED`, `GET /api/config`, `POST/GET /api/scenes` for v1 and v2, `feature_disabled`, `/healthz` field, SQLite backup note, `sharePage` meta | F0a | v1 rows and ids unchanged (fixtures); v2 round trip; flag off = today's behaviour for every route (test matrix); backup procedure in the PR; migration check (no new migration needed) | `apps/server/src/{config,app,scenes}.ts` (additive), `apps/server/src/routes/config.ts`, tests |
| **F10** Layered stream and capacity | `SceneRenderer` with `setMix` and fire chunks; cost-weighted capacity (`MAX_RENDER_UNITS`); `FIRE_COST`; 503 semantics; 160 kbps decision | F1, F2, F9 | Fire-only, rain+fire and rain-only broadcasts render; capacity sum respected (test); flag off ⇒ identical capacity behaviour with `MAX_RENDERS`; per-stream cost measured and recorded | `apps/server/src/stream/*`, `packages/scene/src/fire/cost.ts` (the `FIRE_COST` value only), tests |
| **F11** NL and Alexa | LLM schema with fire groups (flag-gated), prompt edit, few-shots, parse/clamp, fire preset names in Alexa vocabulary and interaction models (generated), README note | F0a, F9 | Schema round trip; a sample of 20 prompts through the parser with a stub model yields valid mixes; flag off = v1 schema exactly; Alexa compile check; no skill republish | `apps/server/src/nl/*`, `apps/server/src/alexa/*`, `alexa/models/*` (generated) |
| **F12** Web state | Store layers, `composeMix`/`splitMix`, persist and My mixes v2, capabilities fetch with fallback, `groups.ts` fire layout | F0a | v1 localStorage and mixes load unchanged; layers round trip through persist; fire layer dropped with a toast when the flag is off; `/api/config` failure = fire off | `apps/web/src/state/*`, `apps/web/src/ui/groups.ts`, `apps/web/src/net/config.ts`, tests |
| **F13** Web audio | `EngineHost`/worklet messages, `audio/fireTimeline.ts`, layer gain/mute/solo, fire events to the visual bus | F1, F2, F12 | A mix plays in the browser worklet; changing a layer is click-free; `startSec` behaviour; events arrive in order at 30 Hz; the rain-only path is unchanged (tests with the existing worklet harness) | `apps/web/src/audio/*` |
| **F14** UI design | `docs/fireplace-ui.md` with phone and desktop layouts, the component inventory, interactions, gestures with keyboard equivalents, the lit-panel behaviour, the lifecycle scrubber, empty and error states, plus static mockups rendered to PNG and a vision-critic pass | F0a | Every Simple-view control of 7.2 placed on phone portrait and desktop; each state of the layer strip drawn; critic score ≥ 7 on the mockups; the build jobs F15a/F15b can start from it without questions | `docs/fireplace-ui.md`, `docs/images/fireplace-ui/*` |
| **F15a** UI: layers and carousel | Layer strip (gain, mute, solo, add/remove), scene picker, carousel filters, mixes and share labels, scene art for fire and mix, keys, onboarding line, tab registry in GlassPanel (`ui/tabs.ts`, created here with the fire tabs pre-registered as lazy imports of `ui/fire/*` stubs, so F15b adds no registry lines) | F12, F13, F14 | Works with the flag on/off; a11y checks (labels, focus order); phone and desktop screenshots; rain-only UI pixel-identical with flag off | `apps/web/src/ui/{GlassPanel,PresetCarousel,SceneArt,MixesSheet,ShareSheet,Onboarding,LayerStrip,ScenePicker}.tsx`, `ui/tabs.ts`, `App.tsx` keys |
| **F15b** UI: fire controls | The fire tabs, Simple/Advanced, chips, thermometer slider, gestures, lifecycle scrubber, sleep timer, Surprise me, gating (3.6), prompt-bar examples | F15a | Every parameter reachable; hidden-when-inapplicable rules; scrubber shows the real curve; screenshots at both sizes; keyboard path for every gesture | `apps/web/src/ui/fire/*` (replaces F15a's stubs), `ui/PromptBar.tsx` |
| **F16** Visual scaffold | `FireScene` skeleton, `params.ts` + tests, tier and governor wiring, `Stage` selection, `/visuals/fire` demo route, `tools/fire-shots.ts`, no-WebGL2 fallback skeleton | F0a | Clear colour at tiers 0/1/2; unit tests for the mapping; screenshots deterministic (same seed → same PNG hash); the rain path unchanged (pixel test) | `apps/web/src/visuals/fire/{index,params,scene,fallback,registry}.ts`, `visuals/Stage.tsx` (select), `tools/fire-shots.ts` |
| **F17** Room and light | Room pass (living room), SDF stones, flame light with falloff and wobble, shadows (tier 2), foreground silhouette, palette | F16 | Wall lit at three intensities; falloff and shadow check; ≥ 4 depth planes; tier 1 budget; screenshots | `visuals/fire/shaders/room.glsl`, `visuals/fire/rooms/living.ts` |
| **F18** Flame, logs, embers | Flame fbm pass with the ramp, log/coal pass, ember and spark particles (stateless), smoke, bloom weighting | F16 | Intensity 0.2/0.6/1.0 and size screenshots without banding or rectangle edges; particle determinism; budget table 7.6 | `visuals/fire/shaders/{flame,log,particles,smoke}.glsl`, `visuals/fire/{flame,logs,particles}.ts` |
| **F19** Hero composition (G1) | Hearth module: composition, camera for the three distance bands, haze, lifecycle in the picture (kindle, roar, embers, collapse), checkpoint | F17, F18 | Gate G1 ≥ 8/10 (three rounds max); tier 2 ≤ 16 ms and tier 1 ≤ 25 ms on a reference phone (numbers in the PR); screenshots in `hold-please-shots/F19/` | `visuals/fire/types/hearth.ts`, `visuals/fire/shaders/haze.glsl` |
| **F20** Rain window (G2) | Window in the room, the glass pass fed by the fire scene, warm bokeh in drops, flash sharing, `mix/hearth-rain` look | F19 | Gate G2; rain-only unchanged (pixel test); lightning flashes through the limiter | `visuals/fire/window.ts`, `visuals/Stage.tsx` (both-scenes mode), `visuals/params.ts` (additive) |
| **F21** Event sync | `FireEngineEvent` → picture, deterministic from the frame hash, latency offset, light merging | F13, F19, F4 | Same frames → same sparks (test); a visual event time equals `frameTime(...)`; flash luminance series ≤ 3/s | `visuals/fire/events.ts`, tests |
| **F22** Stove, gas, coal (G3) | Three housings with compositions, `cabin` room, glass door and soot, blue-yellow gas, voronoi coal bed | F19 | Gate G3; door closed/open shots; each at tier 1 budget | `visuals/fire/types/{stove,gas,coal}.ts`, `rooms/cabin.ts` |
| **F23a** Electric, camp, pit, chiminea (G4) | Four compositions, `outdoors` room (sky, stars, trees, seat), LED ribbon | F19 | Gate G4; night camp shot; electric reads as electric | `visuals/fire/types/{electric,camp,pit,chiminea}.ts`, `rooms/outdoors.ts` |
| **F23b** Candle, torch, forge, sauna, leaf, yule (G5) | Remaining compositions, `hall` room | F19 | Gate G5 | `visuals/fire/types/{candle,torch,forge,sauna}.ts`, `rooms/hall.ts` |
| **F24** Accessibility, performance (G6) | Reduced motion, flash luminance test, governor levers, hidden-tab rate, wake lock, dim mode, context loss, phone profile, final screenshot set | F15b, F20, F21, F22, F23a, F23b | Gate G6; budgets met on a mid-range Android phone and an older iPhone (numbers) or, if no device is available, the measured desktop throttled numbers with the gap stated; a11y checks | `visuals/fire/*` (fixes), `visuals/quality.ts` (additive levers), tests |
| **F25** Load and end-to-end | `tools/load-test.ts` with mixes, capacity constants, an end-to-end script (save, share, open, stream) with the flag on in a local container | F8a, F10, F13 | Load result at the planned `MAX_RENDER_UNITS` (CPU peak ≤ 80 % of one core at the planned load, memory < 256 MiB); the e2e script passes in the CI docker smoke; numbers in `docs` | `tools/load-test.ts`, `tests/e2e/*`, `.github/workflows/ci.yml` (additive step) |
| **F26a** Release v1.1.0 | Version bump, README and `docs/design.md` pointer, `docs/fireplace.md` "as built" corrections (estimates replaced), release notes, SQLite backup, deploy with `FIRE_ENABLED=0`, tag | F8b, F11, F24, F25 | `/healthz` reports 1.1.0 and `fire: false`; production behaves as before (read-only smoke script: presets, a rain stream for 5 s); rollback plan stated | `package.json` versions, `README.md`, `docs/*` |
| **F26b** Switch on | Dokploy: `FIRE_ENABLED=1`, `MAX_RENDER_UNITS` from the F25 result; production smoke; owner-visible checklist | F26a | `/healthz` reports `fire: true`; a fire stream for 5 s through the existing safeguards; presets list includes fire; rollback = set `FIRE_ENABLED=0` | Dokploy env (via the documented API rules) |

### 9.2 Waves

| Wave | Jobs (parallel inside the wave) | Starts when |
|---|---|---|
| **W0** | F0b, F0a | now (F0a merges after F0b) |
| **W1** | F1, F2, F9, F12, F14, F16 | F0a merged (and so F0b) |
| **W2** | F3, F4, F7, F10, F11, F13, F17, F18 | their dependencies in the table |
| **W3** | F5, F6, F15a, F19 | F4 · F4 · F12+F13+F14 · F17+F18 |
| **W4** | F8a, F15b, F20, F21, F22, F23a, F23b | F2–F7 · F15a · F19 · F19+F13+F4 · F19 |
| **W5** | F8b, F24, F25 | F8a · F15b+F20+F21+F22+F23a+F23b · F8a+F10+F13 |
| **W6** | F26a, F26b | F8b+F11+F24+F25 · F26a |

A job may start as soon as **its** dependencies have merged; the waves only group them. The three tracks (audio engine F1–F8b, server/web state F9–F15, visuals F16–F24) share no source directories except the registries listed above, so they run in parallel sub-chats.

### 9.3 Briefing a build job

Each build brief carries: the playbook path; this doc's section numbers for the job; the job's row (deliverables, acceptance, owned files); the rule "edit only owned files"; the `BUN_CONFIG_REGISTRY` setting; the evidence folders; the fix-round limit of 3; the documentation rule (a module header says what the file is; comments only for a non-obvious why; no history or roadmap in code or docs); the flag rule (everything behind `FIRE_ENABLED`); and "do not edit `docs/fireplace.md` except in the job that owns the as-built pass" (F26a).

## 10. Risks and open questions

1. **No ground-truth audio.** The research found no published event rates, spectra or amplitude exponents for burning wood; the model is a power-law analogy (Houle & Sethna, Sethna et al.), and the roar slope comes from Chadwick & James whose α range (about 2.2–3.4) was not re-checked. The shipped values are tuned against harness bounds only (section 11).
2. **Fire may sound fake.** The usual causes (flat spectrum, regular crackle, no body, one voice type, no lifecycle) each have a countermeasure here, but the owner's ear is the judge. Mitigation: listening gates with saved evidence; F3, F4 and F8b are the places to iterate; a fix round costs one job, not a redesign.
3. **Phone performance is unmeasured.** Budgets and particle counts were measured on an Apple M3 Max (Metal) and throttled-desktop SwiftShader only; the stateless-particle and RGBA8 choices avoid the known mobile pitfalls.
4. **Visual bar.** The gate was 8/10 and was not reached; each visual job shipped its best of three rounds (scores 5 to 7 of 10 from a small vision model). A critic score is a heuristic.
5. **Cost and capacity.** Rain+fire per stream costs about 1.3 to 1.4 rain broadcasts and fire alone about 0.9 (`docs/load-fire.md`); `FIRE_COST` is 1.0 and `MAX_RENDER_UNITS` 12 is recommended at 1 CPU and 256 MiB. The flag makes it reversible.
6. **Scene v2 blast radius.** Every consumer of `Scene` is affected (store, persist, mixes, share, NL, Alexa, stream). Mitigations: expand/contract, v1-form for rain-only, fixtures from master (F0b), flag gating, SQLite backup before the first writer deploy, and F9/F12 shipping readers first. Rollback: set `FIRE_ENABLED=0` (v2 rows stay in the database, `GET /api/scenes/:id` still serves them, the client shows them as unavailable); redeploying the old server image is not safe once v2 rows exist (the old `GET /api/scenes/:id` throws on `v:2`), so the SQLite backup from F26a is the way back. Old cached clients ignore the `scene2` and `mixes2` keys (2.6) and cannot destroy v2 data.
7. **No config route existed.** `/api/config` is new surface (GET, no state, no auth). Alternative considered: extend `/api/llm/status`, rejected because it is about the LLM connection.
8. **Review gaps.** Some jobs were reviewed manually by a second agent because CodeRabbit was unavailable.
9. **The existing flaky CI test** ("ten minutes of random rain and surface sweeps stay finite and below -1 dBFS", `tests/audio/render.test.ts`) may fail unrelated to a PR; the playbook says re-run once and report it. The fire sweep test is shorter to avoid adding a second flake.
10. **Shadertoy sources were not read** (blocked in research). No Shadertoy code is used; the techniques are standard and re-derived. If a job wants to adapt a shader it must record the licence first (many are CC BY-NC-SA).
11. **Cross-engine floating point.** Browser (V8) and server (JSC) can differ in the last bit; the design requires seed-stable behaviour inside each engine and equal golden hashes on the CI runner, not bit equality across engines. Perceptually identical is enough.
12. **Alexa.** The skill is not republished by the release; fire preset names reach it only when the owner republishes the models (`alexa/README.md`). `ALEXA_SKILL_ID` must stay the full `amzn1.ask.skill…` id (a short id previously crashed deploys).
13. **MP3 at 128 kbps** may smear transients; the wood-stove crackle onset is lost after decode (section 11). 160 kbps was not measured.
14. **Open question for the owner (does not block):** whether to keep "tended" as the default life mode for the hero preset (a fire that changes over an hour) or `steady` (a constant fire for sleep). The doc defaults to `tended` for hearth presets and `steady` for `fire/embers` and `fire/gas-log`.

### 10.1 Differences from the decision log

| Change | Reason |
|---|---|
| `director` is kept in `shared` (as decisions.md has it; an earlier draft moved it to the rain layer and was reverted) | The rain director supplies the wind gust curve that the flue needs, so a fire-only mix still uses it |
| `env.space` keeps its seven choices; `cabin` and `hall` are internal reverb spaces | A per-choice `available` flag does not exist in `PARAMS`; the room parameter of the fire layer chooses the internal space |
| `room.windowOpen` (not `room.window`) | `window` is already a rain surface name and a visual concept; avoids a clash in the UI map |
| Job table columns are `Job / deliverables / dependencies / acceptance criteria / owned files`, not design §15's `Job / Scope / Depends on / Acceptance criteria` | The brief for this document asked for the ownership column; ids use `F` |
| `FIRE_ENABLED` reaches the client through a new `GET /api/config` | There is no existing config route; extending `/api/llm/status` would mix concerns |
| No remote fire timeline route | The function is cheap and identical on both sides; the rain route exists for a reason that does not apply (5.6) |
| Capacity: `MAX_RENDER_UNITS` (unset means the value of `MAX_RENDERS`), `MAX_RENDERS` kept | Weighted units were required; an unset new variable keeps production behaviour unchanged until F26b |
| Fire layer ids use the base `0x66697200` rather than ids from 14 | A distinct high range cannot collide with the director constants or later rain ids |


## 11. Known limits

These limits are present in the shipped build.

- Audio was built and tested by measurement, not by listening. No field recordings exist; the harness bounds in `tools/fire-metrics.ts` are the only calibration.
- Visual quality was scored by a small vision model at 5 to 7 of 10, and photographic realism at 2 to 6. The visual gates G1 to G5 (8 of 10) were not reached.
- Phone performance has not been measured on a device. The numbers come from an Apple M3 Max with Metal and from throttled-desktop SwiftShader only.
- 105 of the section 8 harness checks fail (146 failed at the start of calibration, 133 before the last crackle round). The failing groups are envelope cross-correlation over 5 s (26), median crest over 1 s (20), Fano factor (16), amplitude distribution (11), median crest over 5 s (10), envelope autocorrelation (4), audible-onset count (4), and 2 each for the 1 to 8 m centroid, event rate against intensity^1.5, high-roar contrast, sleep centroid, sleep event rate, the distance centroid sweep and the intensity centroid sweep.
- Bonfire crackle onsets are 26.66 % below the target count. The wood-stove crackle onset is lost after MP3 decode. Stove-open registers 252 of 357 audible scheduled onsets (29.4 % low). The wood-hearth intensity sweep has a 50.3 % maximum error against 25 %.
- Shared wind limits the distance loss for candle (8.92 dB over 1 to 8 m) and leaf-pile (14.60 dB).
- The everything-on stress scene (about 1.05 rainUnit against a cap of 1.0) and mix/cabin-storm (about 2.0 against 2.0) sit at or over their CPU caps (section 4.9). The stress scene is not a preset; `mix/cabin-storm` is a shipped preset, so users can reach its CPU cap. The load numbers come from a loaded laptop in Docker, not from the production host.
- The picture does not follow the director's burn cycle. `fire.curves` is not passed to the fire scene (`apps/web/src/visuals/fire/playerStage.ts` passes only the ember curves when the fire layer is muted), so the picture follows the parameters, Intensity included, and not the director's burn, heat and mass curves.
- On a landscape desktop the open control panel covers the right 40 % of the picture (it starts at x 777 of 1280), so the window of the rain+fire mixes, which sits on the right, is hidden. The "Hide interface" button in the panel header (key `H`) hides the panel; the Show button in the corner brings it back.
- A seek with the lifecycle scrubber restarts the engine, so it moves both layers of a mix to the same scene second. The rain has no clock of its own, and a scrub cannot move the fire alone.
- The Alexa interaction models carry the 22 fire slot values but are not republished by the release. Republish them after the fire layer is enabled (`alexa/README.md`).
- Rain visuals on main are byte-identical (SHA-256 of PNGs; SwiftShader, 640×360, tier 2, seed 101, t = 3 s, 10 cases including window-storm `ac98a60efea6…`) to 7cf0ef3, the last rain-visual commit before the fire work, and to 8031d3c. They differ from the v1.0.0 tag in all 10 cases, because the design pushes #43 and #44 changed the rain shaders after v1.0.0 and have been in production since.
- Of the 13 fire gallery heroes (Metal, 1280×720, seed 101, t = 3 s), 9 are identical to 8031d3c and 4 changed on purpose: wood-hearth and mix/hearth-rain by the phase wrap fix (#99), gas-log and coal-grate by the smoke and sparks fix (#100).
- Metal tier-1 bench on main (15 presets × 2 viewports, 30 cases): median 16.7 ms and p95 16.7 to 16.8 ms on an Apple M3 Max, against the gate of p95 ≤ 25 ms. A hidden tab for 10 s makes 0 requestAnimationFrame calls, 0 timers and 0 GL draws. The laptop was not idle during the run (load average 14 to 35).
- Fire streams use MP3 at 128 kbps; 160 kbps was not measured. The stream tool does not report underruns.
