# Fireplace UI design (F14)

UI design for the fire layer of hold-please: phone and desktop layouts, components, interactions, lit-panel behaviour, the lifecycle scrubber, states and tokens. The product spec is [fireplace.md](fireplace.md) (parameters in section 3, director in 5, frontend in 7); this document is the contract for F15a (layers, picker, carousel) and F15b (fire controls). Section numbers written "3.6" or "7.2" refer to fireplace.md.

Mockups are static HTML rendered to WebP by `docs/images/fireplace-ui/src/build.mjs`. They show the intended layout and states; where text and mockup disagree, the text wins.

| Mockup | Shows |
|---|---|
| `phone-1-simple.webp` | Phone portrait, Fire tab, Simple view |
| `phone-2-layers-picker.webp` | Layer strip, scene picker, carousel filters |
| `phone-3-lifecycle.webp` | Life tab: scrubber, sleep timer, foley |
| `phone-4-advanced.webp` | Advanced view of the Fuel tab |
| `desktop-1-fire-rain.webp` | Desktop, hearth with rain window |
| `sheet-layer-states.webp` | Every state of the layer strip |
| `sheet-housing-chips.webp` | The ten housing stills |
| `sheet-empty-error-states.webp` | Empty and error states |

## 1 Principles

| Principle | What it means in the UI |
|---|---|
| Fire is the interface | The picture fills the screen. Controls are glass over it. Gestures on the fire (drag, pinch) change real parameters. The thermometer sits on the picture, not in the panel. |
| Lit panels | While a fire layer is audible, panel borders, highlights, chips and slider fills take the flame's light colour through one CSS variable, `--fire-light`. Text never flickers. |
| Phone first | Portrait phone (390 × 844) is designed first; desktop (1440 × 900) adds width, not features. Every control is reachable at 390 px wide with a 44 px hit target. |
| Simple by default | Simple view shows the parameters with `level: "simple"` (3.1). Advanced is a per-layer toggle remembered in prefs. |
| Nothing by picture alone | Every gesture has a keyboard path and a plain slider (section 4). Every state has text. |
| Rain-only unchanged | With the flag off nothing in this document renders. With the flag on and no fire layer the panel only gains the layer strip and the picker filters. |

## 2 Screens

![Phone portrait, Simple view](images/fireplace-ui/phone-1-simple.webp)
*Phone portrait, Fire tab, Simple view. The sheet is at its half snap.*

### 2.1 Phone portrait (≤ 720 px wide)

The existing bottom sheet (`SheetHandle`, `ui/sheet.ts` `heights()`) is kept: peek `max(316, 35 %)`, half `62 %`, full `100 %` of the viewport. The mockups draw the sheet at in-between drag heights.

| Zone | Position and size |
|---|---|
| Brand chip | top-left, `left 14, top 18`, 44 px high, blur 16 |
| Picture | full bleed behind everything; the fire sits at about 35 % of the viewport height when the sheet is at half snap, moved by the distance gesture |
| Thermometer | right edge, `right 10, top 72`, 54 px wide, height `clamp(150, stageVisible − 90, 360)`; hidden when `stageVisible < 280 px` (`stageVisible` = viewport height − sheet height). When hidden, an Intensity slider takes its place: the first slider of the Fire tab, and a one-line Intensity bar above the tab strip on the other tabs; only one of the two is in the DOM, so there is one intensity slider for assistive tech. |
| Gesture hint | two dashed pills over the picture (drag arrow: "Distance 2.5 m"; pinch: "Size") for the first fire view, hidden after the first gesture or 8 s, `prefs.hintsSeen` |
| Sheet header | handle 44 × 20 (existing `SheetHandle`), title row 32 px, transport bar (existing `TransportBar`, 52 px) |
| Layer strip | 52 px lanes, two side by side (each ≥ 170 px), 8 px gap, 10 px below the transport bar |
| Scene picker | "Scenes" heading row 32 px, filter chips 44 px, cards 104 px high, width `clamp(132px, 40%, 168px)` (existing `.cards`) |
| Tab strip | 44 px high, horizontal scroll with edge fade (existing `useEdgeFade`), only the active layer's tabs plus its shared tabs |
| Tab content | scrolls inside the sheet; the last element is the action row: Surprise me (primary) and Advanced (toggle), 48 px high |
| Prompt bar | the existing `PromptBar` at the top of the peek stop; unchanged placement |

At peek the sheet shows the title, transport, layer strip and the scene cards. Half adds the tab strip and the first controls. Full shows the whole tab.

![Layers and picker on phone](images/fireplace-ui/phone-2-layers-picker.webp)
*Layer strip, scene picker with filter chips, Fire tab with the in-panel Intensity slider (thermometer hidden at this sheet height).*

### 2.2 Phone landscape

Landscape phones (`max-height: 500px` at any width) never use the bottom sheet: a sheet would cover 60 % of a 390 px picture.

| Aspect | Rule |
|---|---|
| Breakpoint | `@media (max-height: 500px) and (orientation: landscape)` overrides the ≤ 720 px sheet rules |
| Panel | right drawer, `width: min(360px, 46vw)`, `top/bottom 12`, `right: max(12px, env(safe-area-inset-right))`, scrolls inside; collapsed state is the existing `prefs.collapsed` |
| Collapsed drawer | header, transport and layer strip only (about 150 px) |
| Thermometer | 20 px left of the drawer, `height: clamp(150, 100dvh − 120, 260)`, vertically centred; hidden while the drawer is collapsed and the picture is the focus (it returns when the user touches the picture) |
| Safe areas | `env(safe-area-inset-left/right)` on the brand chip and thermometer |
| Gestures | same as portrait; the vertical drag range is the picture height |
| Cards | 2 rows of 3 are not used: the carousel stays one horizontal row, card height 88 px |

### 2.3 Desktop (> 720 px wide)

![Desktop, hearth with rain window](images/fireplace-ui/desktop-1-fire-rain.webp)
*Desktop 1440 × 900, hearth and rain. The panel shows the whole Simple view in one scroll.*

| Zone | Position and size |
|---|---|
| Panel | right, `top/bottom 24`, `right 24`, `width 480` (the rain-only panel stays 400 until a fire layer exists; the width change is animated 280 ms), radius 28 |
| Brand chip | top-left `32, 28` |
| Thermometer | 20 px left of the panel (`left = panelLeft − 74`), `top 220`, 54 × 360 |
| Prompt bar | bottom-left `32, 28`, 330 px |
| Fire | the picture's focus; the room fills the screen; the window (when rain exists) is at the back wall |
| Hints | same dashed pills, "Scroll to resize" instead of "Pinch" |

### 2.4 Where each Simple control sits (7.2)

The Fire tab in Simple view is the **overview**: it lists the controls people use most, in one scroll. Every control is also on its own tab (same state, same component), so the tab strip can reach any one of them. Each tab renders only while active, so there are no duplicate sliders in the DOM.

| Control (7.2) | Parameter | On phone | On desktop |
|---|---|---|---|
| Housing | `fire.housing` | Fire tab, first row: horizontal chip scroller, 72 × 48 still + label, 10 chips, 64 px wide hit area minimum | Fire tab, first row: same scroller, 5 chips visible, edge fade |
| Fuel | `fuel.gas/coal/electric` (one-hot) | Fire tab, second row: four chips, 44 px high; also first row of the Fuel tab | Fire tab, second row (small chips); also Fuel tab |
| Intensity | `fire.intensity` | Thermometer at the right edge of the picture; below 280 px of visible picture it becomes the first slider of the Fire tab | Thermometer left of the panel; no panel slider |
| Size | `fire.size` | Fire tab slider; gesture: pinch on the fire | Fire tab slider; gesture: wheel or trackpad pinch on the fire |
| Distance | `fire.distance` | Fire tab slider; gesture: drag the fire vertically | Fire tab slider; gesture: drag the fire vertically |
| Crackle | `burn.crackle` | Fire tab slider; also Sound tab | Fire tab slider; also Sound tab |
| Dampness | `fuel.moisture` | Fire tab slider (only when wood fraction > 0.1); also Fuel tab | same |
| Room | `room.kind` | Fire tab, last row of the overview: four chips; also Room tab | same |
| Lifecycle | `life.mode`, `life.sleepMin` | Life tab: mode chips, scrubber (340 × 132), sleep timer row | Fire tab, below Room: mode chips and scrubber (396 × 96); the Sleep chip shows the duration; full timer row in the Life tab |
| Foley | `foley.*` | Foley tab (five toggles); the Life tab ends with the same toggles as a shortcut | Fire tab, below the scrubber; Foley tab |
| Surprise me | `generateFire(seed)` | Action row at the bottom of every fire tab; also in the "Scenes" heading row | Action row at the bottom of the panel scroll; also in the "Scenes" heading row |
| Advanced | `prefs.advanced.fire` | Action row, next to Surprise me | Action row |

![Lifecycle tab on phone](images/fireplace-ui/phone-3-lifecycle.webp)
*Life tab: the scrubber draws the director's burn curve for the next hours.*

Simple view per tab, derived from the `level` column of 3.1 (hidden entries follow 3.6):

| Tab | Simple view shows | Hidden in Simple |
|---|---|---|
| Fire | the overview above | – |
| Fuel | fuel chips, wood species chips (wood > 0.1), Dampness (wood > 0.1) | log size, resin, the three blend sliders |
| Sound | Crackle (wood > 0.1) | pop, body, hiss, flicker, width, flue.* |
| Stove | Door (only `housing = stove`); the tab is hidden in Simple for sauna, forge and chiminea because they have no Simple controls | iron, air |
| Room | room chips | room size, window ajar, `shared.env` |
| Life | mode chips, scrubber, sleep timer, foley shortcut | start, cycle length, log feeding, settling |
| Foley | five toggles (gated, section 11) | – |
| Look | hint text, Dim toggle, Visuals chips (Off, Calm, Full = `prefs.visuals`) | glow, smoke, sparks, haze, tint |

Advanced adds every other applicable parameter of the tab, in the order of 3.1. Two shared groups that the fire reads are reachable from fire tabs in Advanced: the Sound tab appends `wind.speed` (needed by `flue.moan`), the Room tab appends `shared.env` (listener, reverb), the Look tab appends `visual.timeOfDay`. `shared.director` stays on the rain tabs.

## 3 Component inventory

### 3.1 Store contract

All components read through selectors on the existing `player` store (`state/store.ts`, zustand). Names below are the contract; fields that do not exist yet are added by F15a in a small additive edit.

| Field or action | Type | Notes |
|---|---|---|
| `scene` | v1 `Scene` | shared groups and the rain layer's params (as today) |
| `layers.rain` | `{gain, mute, solo} \| null` | `null` = no rain layer; gain dB −24..+6 |
| `layers.fire` | `{gain, mute, solo, params} \| null` | `params` holds the groups `fire fuel burn stove flue room foley life look`; path `fire.intensity` is `layers.fire.params.fire.intensity` |
| `capabilities` | `{status: "loading" \| "ok" \| "failed", fire: boolean, layers: string[], sceneVersions: number[]}` | from `GET /api/config`, set once at startup |
| `prefs.advanced` | `{rain: boolean, fire: boolean}` | new prefs field, default both `false` |
| `prefs.dim`, `prefs.hintsSeen` | boolean | new prefs fields (dim mode, gesture hints) |
| `prefs.sleepMin`, `prefs.visuals`, `prefs.collapsed` | existing | |
| `tab` | string | stays a string; a tab id belongs to exactly one layer or to shared |
| `notice` | string | existing live-region text, used for every announcement below |
| `setLayer(type, patch)`, `addLayer(type, presetId?)`, `removeLayer(type)` | actions | `patch` ⊆ `{gain, mute, solo}`; `addLayer` adds at 0 dB |
| `setFireParam(path, value)`, `applyFire(params, name?)` | actions | `applyFire` is used by presets and Surprise me; both clamp with `clampMix` rules |
| `useFireParam(path)` | hook, `ui/fire/useFireParam.ts` | returns `[value, set]`; value from `layers.fire.params` |

### 3.2 F15a components

| Component | File (`apps/web/src/`) | Props | Reads | Keyboard | Aria |
|---|---|---|---|---|---|
| `GlassPanel` (changed) | `ui/GlassPanel.tsx` | none (as today) | `tab`, `layers`, `capabilities`, `prefs.advanced`, `prefs.collapsed`, `layers.fire.params.fire.housing` for tab gating | `Tab` order: handle, header, transport, layer strip, picker, tab strip, tab content, action row | existing `region`; adds `data-lit="fire"` on the app root while the fire layer is present and unmuted |
| `tabs.ts` | `ui/tabs.ts` | `tabsFor(ctx): TabDef[]` | `ctx = {layer, layers, housing, wood, advanced}` | – | – |
| `LayerStrip` | `ui/LayerStrip.tsx` | none | `layers`, `capabilities`, `tab` | section 6 | `role="group"` `aria-label="Layers"` |
| `LayerLane` (internal) | `ui/LayerStrip.tsx` | `type: "rain" \| "fire"` | `layers[type]`, any solo | `Enter`/`Space` selects the layer for editing; `M`/`S` are separate buttons | lane body `button` `aria-pressed` = being edited |
| `AddLayerPopover` (internal) | `ui/LayerStrip.tsx` | `type` | `listPresets()` of that kind, last used | `ArrowUp/Down` list, `Enter` adds, `Escape` closes and returns focus to the lane | `role="dialog"` `aria-label="Add fire layer"`, list `role="listbox"` |
| `LayerPopover` (internal) | `ui/LayerStrip.tsx` | `type` | `layers[type].gain`, `layers` count | Slider keys, `Delete` focuses Remove | `role="dialog"` `aria-label="Fire layer"` |
| `ScenePicker` | `ui/ScenePicker.tsx` | none | `capabilities.fire`, `layers`, `preset`, filter state (component state, default All) | filter chips: `ArrowLeft/Right` move and select, `Home/End` | heading `h2` "Scenes"; chips `role="radiogroup"` `aria-label="Show"` with `role="radio"` |
| `PresetCarousel` (changed) | `ui/PresetCarousel.tsx` | `filter: "all" \| "rain" \| "fire" \| "mix"` | `listPresets()`, `layers`, `preset` | arrows move focus between cards (roving tabindex), `Enter` applies, `[`/`]` global | cards `role="listbox"` / `option`, `aria-selected`, name `Stove, fire` |
| `SceneArt` (changed) | `ui/SceneArt.tsx` | `{preset: string}` as today | `listPresets()` entry | – | `aria-hidden` (decorative; the card names it) |
| `MixesSheet` (changed) | `ui/MixesSheet.tsx` | none | saved mixes, `layerLabel(mix)` | as today | each row's label includes the layer label |
| `ShareSheet` (changed) | `ui/ShareSheet.tsx` | none | current mix, `shareText(mix)` | as today | as today |
| `Onboarding` (changed) | `ui/Onboarding.tsx` | none | `capabilities`, `route` | as today | the added line is inside the existing `aria-live` region |
| `FireOverlay` (stub) | `ui/fire/FireOverlay.tsx` | none | `layers.fire`, sheet height | see 4 | created by F15a as an empty stub, mounted by `App.tsx` behind `capabilities.fire`; F15b fills it so `App.tsx` is not edited again |
| App keys | `App.tsx` | – | `layers` | `f` mute fire, `r` mute rain | announces through `notice`: "Fire muted" / "Fire on" |

### 3.3 F15b components (`ui/fire/`)

| Component | File | Props | Reads | Keyboard | Aria |
|---|---|---|---|---|---|
| `FireTab`, `FuelTab`, `SoundTab`, `StoveTab`, `RoomTab`, `LifeTab`, `FoleyTab`, `LookTab` | `ui/fire/<Name>Tab.tsx` | none (default export, lazy) | `prefs.advanced.fire`, `layers.fire.params`, `gating.ts` | – | `role="tabpanel"` `aria-labelledby` tab id (existing pattern) |
| `ChipRow` | `ui/fire/ChipRow.tsx` | `{label, options: {id, label, still?}[], value, onChange, size?: "md" \| "sm"}` | – | radiogroup: `ArrowLeft/Right` select, `Home/End` | `role="radiogroup"` `aria-label={label}`, chips `role="radio"` `aria-checked` |
| `HousingChips` | `ui/fire/HousingChips.tsx` | none | `fire.housing` | as `ChipRow` | label "Housing"; chip name = housing label ("Fire pit") |
| `housingStills.ts` | `ui/fire/housingStills.ts` | `housingStill(id): string` (data URI) | – | – | `<img alt="">` (the label names the chip) |
| `FuelChips` | `ui/fire/FuelChips.tsx` | none | `fuel.gas/coal/electric` | as `ChipRow` | label "Fuel"; no chip is checked when the blend is mixed; the group `aria-description` is "Blended" |
| `Thermometer` | `ui/fire/Thermometer.tsx` | `{height}` | `fire.intensity` | arrows ±0.01, `PageUp/Down` ±0.1, `Home/End` 0 / 1, double-click resets to 0.6 | `role="slider"` `aria-orientation="vertical"` `aria-label="Intensity"` `aria-valuemin 0` `aria-valuemax 100` `aria-valuetext="60 percent"` |
| `useFireGestures` | `ui/fire/useFireGestures.ts` | `(el: RefObject<HTMLElement>)` | `fire.distance`, `fire.size` | see 4 | – |
| `FireOverlay` | `ui/fire/FireOverlay.tsx` | none | `layers.fire`, `prefs.hintsSeen`, sheet height | focus region: section 4 | `role="slider"` "Fire distance and size" (see 4), gesture hints `aria-hidden` |
| `ParamSlider` | `ui/fire/ParamSlider.tsx` | `{path, label, map?: "linear" \| "log", unit?}` wraps `ui/Slider.tsx` | `useFireParam(path)` | Radix slider keys | `aria-label` label, `aria-valuetext` with unit ("2.5 m") |
| `Gating` | `ui/fire/gating.ts` | `visible(path, ctx): boolean`, `woodFraction(fuel)` | `housing`, fuel axes, `layers.rain`, `room.kind` | – | – |
| `AdvancedToggle` | `ui/fire/AdvancedToggle.tsx` | none | `prefs.advanced.fire` | `Enter`/`Space` | `button` `aria-pressed`, label "Advanced controls" |
| `LifecycleScrubber` | `ui/fire/LifecycleScrubber.tsx` | `{width, height}` | `life.*`, `fire.size`, `fuel.logSize`, `fuel.moisture`, `foley.*`, `fire.housing`, scene seed, scene clock | section 10 | `role="slider"` playhead + visually hidden event list |
| `burnCurve.ts` | `ui/fire/burnCurve.ts` | `sampleBurn(slice, seed, fromSec, horizonSec)` | – | – | – |
| `SleepTimer` | `ui/fire/SleepTimer.tsx` | none | `prefs.sleepMin`, `life.mode`, `life.sleepMin` | chip row keys | `role="radiogroup"` "Sleep timer" |
| `FoleyToggles` | `ui/fire/FoleyToggles.tsx` | none | `foley.*`, gating | `Space` toggles | `button` `aria-pressed`, name "Poker" |
| `SurpriseMe` | `ui/fire/SurpriseMe.tsx` | none | `layers`, last seed | `Enter`/`Space` | `button` "Surprise me"; result announced through `notice` |
| `PromptBar` (changed) | `ui/PromptBar.tsx` | as today | `layers`, `capabilities.fire` | as today | example chips are `button`s inside the existing list |

Tests live next to the code (`*.test.ts`), as in `ui/sheet.test.ts`: `tabs.test.ts`, `gating.test.ts`, `burnCurve.test.ts`, `gestures.test.ts` (pure mapping functions), `litPanel.test.ts` (section 5).

## 4 Interactions and gestures

Every gesture has a keyboard path and a plain slider that sets the same parameter. A gesture and its slider never disagree: both call `setFireParam` and both display the same value text.

| Control | Parameter | Gesture | Keyboard (focus on the fire region) | Plain slider |
|---|---|---|---|---|
| Distance | `fire.distance` 0.3..30 m | Drag the fire vertically. Up = farther (the fire recedes up the picture). Full range over 60 % of the picture height, log scale, 0.5 px dead zone | `ArrowUp`/`ArrowDown` ×1.1 / ÷1.1; `PageUp`/`PageDown` ×1.5 / ÷1.5; `Home` 0.3 m; `End` 30 m | Fire tab "Distance", log position: `m = 0.3 · 100^p`, `p` 0..1, step 0.01; text "2.5 m" |
| Size | `fire.size` 0..1 | Pinch on touch (`size += ln(scale) / ln 30`, because `D = 0.1·30^size`); wheel or trackpad pinch (ctrl+wheel) over the fire on desktop (`size −= deltaY · 0.0015`) | `+` / `=` and `-` ±0.02; `Shift` ×5 | Fire tab "Size" 0..1 step 0.01; text "1.2 m" (`D`) |
| Intensity | `fire.intensity` 0..1 | Drag the thermometer thumb | `ArrowUp/Right` +0.01, `ArrowDown/Left` −0.01, `PageUp/Down` ±0.1, `Home/End` 0 / 1 | the thermometer is the slider (in-panel slider when it is hidden) |
| Gain of a layer | `layers.*.gain` | – | in the layer popover slider: arrows ±1 dB, `PageUp/Down` ±6 dB, `Home/End` −24 / +6 | the popover slider |

Rules:

| Rule | Detail |
|---|---|
| Fire region | `FireOverlay` is a transparent element over the fire's bounding box (the fire's centre ± 0.35 × picture width), `touch-action: none`, `tabindex="0"`, `role="slider"`, `aria-label="Fire distance"`, `aria-orientation="vertical"`, `aria-valuemin 0.3`, `aria-valuemax 30`, `aria-valuetext="2.5 metres. Plus and minus change size."`, `aria-keyshortcuts="ArrowUp ArrowDown PageUp PageDown Home End + -"` |
| Not a pointer trap | Outside the region, vertical touch drags still scroll the sheet and the picture does not capture the pointer. Pinch anywhere over the picture (outside the sheet) is size. |
| Pointer handling | Pointer events; one pointer = distance drag after 6 px of movement (below that it is a tap, which toggles chrome as today); two pointers = pinch. A drag that starts on the sheet never reaches the overlay. |
| Smoothing | The renderer and engine already smooth distance and size (200 ms); the UI sends at most one `setFireParam` per animation frame and the value text updates immediately |
| Wheel | `wheel` listener is non-passive only on the overlay and calls `preventDefault()` there; elsewhere the page scrolls as normal |
| Double-tap on the fire | resets distance and size to their defaults (2.5 m, 0.4), announced through `notice` |
| Touch feedback | while dragging, a pill shows the live value ("Distance 4.1 m") 24 px above the touch point, 12 px type, removed 600 ms after release |
| Reduced motion | the pill still shows; no easing on the hints |
| Global keys | `Space` play/pause, `h` chrome, `Escape` leave immersive, `t` strike (rain), `m` master mute, `[` `]` previous/next preset of the current kind, `f` mute fire, `r` mute rain. The new keys are ignored while focus is in an input, select, textarea or a `role="slider"` that handles the same key (`+`/`-` never reach `App.tsx`). |

![Advanced view](images/fireplace-ui/phone-4-advanced.webp)
*Advanced view of the Fuel tab: blend sliders, species, log size, resin. (For a hearth the tab strip has no Stove tab and does have Foley; `flue.*` (Draft, Flue moan) sit on the Sound tab, per section 9.)*

## 5 Lit-panel behaviour

The renderer (`visuals/fire/`) computes the colour the fire throws on the room and writes it to `document.documentElement.style` as `--fire-light` (a colour, default `#ffb15c`) at **4 Hz**. The UI only reads it.

| Item | Rule |
|---|---|
| Registration | `@property --fire-light { syntax: "<color>"; inherits: true; initial-value: #ffb15c }` in `ui/Lit.module.css` (new, F15a) so it can transition |
| Smoothing | `:root { transition: --fire-light 250ms linear }`; at 4 Hz updates this gives a continuous glow, never a step |
| Consumers | border: `color-mix(in srgb, var(--fire-light) 42%, transparent)`; glow: `box-shadow: 0 0 46px color-mix(in srgb, var(--fire-light) 20%, transparent)`; selected chip fill and slider fill gradient stop; focus ring. Panel background and all text colours are constants. |
| Scope | active only while `data-lit="fire"` is on the app root (fire layer present, unmuted, not soloed out). Otherwise the existing mint tokens apply and the renderer removes the property. Rain-only scenes never see it. |
| Flicker amplitude | luminance peak-to-peak of `--fire-light` ≤ 10 % of its mean within any 1 s window, ≤ 6 % per 250 ms step; power content ≤ 2 Hz. Mean luminance of `#ffb15c` is 0.53 (WCAG relative luminance). |
| Flash limit (WCAG 2.3.1) | pops (spark bursts, flares, collapses) may raise `--fire-light` by up to +15 % luminance, rise ≥ 100 ms, decay ≥ 200 ms; at most 3 per second counting lightning, through the shared limiter `visuals/flash.ts`; no saturated red (R / (R+G+B) < 0.8; the base colour is 0.49) |
| Area | the lit region is borders and glows only (< 25 % of any 10° field of view); fills do not flicker |
| Test | `ui/litPanel.test.ts` feeds 60 s of the renderer's `--fire-light` series (fixed seed, pop-heavy preset) through the WCAG flash counter and asserts ≤ 3 general flashes in any second and ≤ 10 % peak-to-peak |
| `prefers-reduced-motion` (or `prefs.visuals = "calm"`) | `--fire-light` is held at the mean colour and follows `fire.intensity` only (updated at 1 Hz, transition 1 s); no hover scale, no sheet or popover animation beyond a 0 ms fade, playhead jumps instead of gliding; hints appear without motion |
| `prefers-contrast: more` | panel background solid `#120a06`, no blur, borders 2 px `#ffd9a0`, glow off, `--fire-light` fixed, chip selected state is outline + check icon in addition to fill |
| `forced-colors: active` | borders and focus use system colours; selected chips show `CanvasText` outline 3 px and a check icon |
| Dim mode (`prefs.dim`) | panel `filter: brightness(0.6)`, background `#0a0604f2`, `--fire-light` mean × 0.55, canvas brightness × 0.5 (renderer uniform), text contrast stays ≥ 4.5:1; the Wake Lock stays on. Toggle: Look tab (Simple) and the Life tab (next to the sleep timer). |
| `visuals: off` | no `--fire-light` updates; panel uses the constant base colour; layout unchanged |

## 6 Layer strip

![Layer strip states](images/fireplace-ui/sheet-layer-states.webp)
*All states of the layer strip.*

Lane geometry: height 52, radius 16, padding 8; icon tile 34 × 34 (radius 12); name 13.5 px / 650; gain text 12 px tabular ("0 dB", "−4 dB"); level bar 4 px high; M and S buttons 32 × 32 visible, 44 × 44 hit area; add-layer lane has a 1.5 px dashed border and a plus icon. A mix has one lane per layer type, at most two layers (`LAYER_TYPES.MAX_LAYERS`), and at least one.

| State | Condition | Visual | Controls | Aria |
|---|---|---|---|---|
| Rain only | `layers.rain`, no fire, flag on | rain lane (tile `#8fb4e026`, icon `#b4d0f0`) + dashed "Add fire" lane | lane body selects for editing; M, S; "Add fire" opens `AddLayerPopover` | group "Layers"; lane button "Rain layer, 0 dB, editing"; add button "Add fire layer" |
| Fire only | `layers.fire`, no rain | fire lane (tile `#ffb15c26`, icon `#ffb15c`) + dashed "Add rain" lane | same | "Fire layer, 0 dB"; "Add rain layer" |
| Both | both layers | two lanes side by side, level bars show gain; picture shows the window (7.5) | same; no add lane | each lane `aria-pressed` = the one being edited |
| Muted | `mute = true` | lane opacity 0.62, bar grey, gain text "muted", M filled with the layer colour; muted fire dims to an ember glow in the picture; muted rain hides the rain overlay; the layer costs 0 server render units | M toggles; `f` or `r` toggles | M `aria-pressed="true"` `aria-label="Mute fire"`; `notice` "Fire muted" |
| Soloed | `solo = true` on one layer | S ring `#fff6e6` with glow; the other lane gets opacity 0.62 and a hatched bar (it behaves as muted) | S toggles; pressing S on a muted layer clears its mute; mute wins if both are set by a link | S `aria-pressed`; other lane `aria-description="Silenced because rain is soloed"` |
| Add layer | tap the dashed lane | popover anchored to the lane, 280 px wide: "Last used", presets of that kind (name + housing or place), "Surprise me" for fire; the added layer starts at 0 dB (the engine applies the pair trim) | `ArrowUp/Down`, `Enter`, `Escape` | `role="dialog"`, list `role="listbox"`; `notice` "Fire added" |
| Flag off | `capabilities.fire = false` | no strip, no picker filters, no tab changes, nothing reserved | – | – |
| Last layer | exactly one layer | in `LayerPopover` Remove is disabled with the hint "A mix needs at least one layer. Add another first." | – | Remove `aria-disabled="true"` `aria-describedby` the hint |
| Remove | two layers, Remove pressed | the first time in a session an inline confirm replaces the button ("Remove fire? [Remove] [Keep]"); afterwards no confirm. Both paths show an Undo toast for 8 s, which restores params, gain, mute and solo | Remove, Undo | `notice` "Fire removed. Undo available" |

```mermaid
stateDiagram-v2
  [*] --> FlagOff: capabilities.fire = false
  [*] --> RainOnly: flag on, rain only
  [*] --> FireOnly: flag on, fire only
  RainOnly --> Both: add fire
  FireOnly --> Both: add rain
  Both --> RainOnly: remove fire (confirm once, undo)
  Both --> FireOnly: remove rain (confirm once, undo)
  Both --> Muted: M on one lane (key f or r)
  Muted --> Both: M again
  Both --> Soloed: S on one lane
  Soloed --> Both: S again
  Muted --> Soloed: S on the muted lane clears its mute
  RainOnly --> RainOnly: remove disabled (last layer)
  FireOnly --> FireOnly: remove disabled (last layer)
```

Lane body tap selects the layer for editing: it sets `tab` to that layer's last used tab (first tab if none). A second tap on the selected lane opens `LayerPopover` (gain slider −24..+6 dB, step 1, double-click resets to 0, and Remove). The tab strip shows the selected layer's tabs: rain tabs are the existing ones (Rain, Surfaces, Thunder, Wind, Environment, Director), fire tabs are in section 9.

## 7 Scene picker and carousel filter chips

`ScenePicker` is the section under the layer strip: a heading row ("Scenes" on the left, "Surprise me" text button on the right when `capabilities.fire`), a chip row, then `PresetCarousel`.

| Item | Rule |
|---|---|
| Chips | All, Rain, Fire, Mixes; 44 px high, 14 px side padding, 13.5 px type, pill radius; selected = ember fill `#ffe3b8 → #ffb15c` with `#2a1308` text (rain-lit panel: existing mint chip) |
| Visibility | the chip row is hidden when `capabilities.fire = false` (the carousel is exactly today's) |
| Filter state | component state, default All, not persisted; changes to the layers do not reset it |
| Data | `listPresets()` filtered by `kind`: Rain = 9 rain presets, Fire = 17 fire presets, Mixes = 5 mix presets; All = rain, then mixes, then fire |
| Empty filter | "No scenes yet" with the filter name; only possible for Mixes when presets fail to load (see 14) |
| Card | width `clamp(132px, 40%, 168px)`, height 104, cover 160 × 96 from `SceneArt`, name 13.5 px / 650, sub-label 11.5 px from `layerLabel` |
| Sub-label | rain: place as today ("Indoors"); fire: housing label; mix: `<fire short name> + <rain short name>` ("Stove + storm"); saved mixes: `<housing> + rain` |
| Selected card | 2 px ring `--fire-light` (lit) or mint; `aria-selected="true"` |
| `[` `]` | step through presets of the current kind: kind of the selected preset id (`fire/…`, `mix/…`, else rain); a custom mix counts as `mix` when it has both layers |

How picking a card applies:

| Picked kind | Current mix | Result |
|---|---|---|
| mix | any | replaces everything (layers, gains, shared) |
| rain | rain only or fire only | replaces the whole mix with that rain scene (as today) |
| rain | both | replaces only the rain layer's params and keeps its gain, mute, solo, the fire layer and shared groups |
| fire | rain only or fire only | replaces the whole mix with that fire scene |
| fire | both | replaces only the fire layer's params and keeps gains, mute, solo, rain and shared groups |

"Surprise me" in the heading row and the one in the tabs do the same thing (section 12).

`SceneArt` covers (procedural, 160 × 96 viewBox, drawn from the preset's params, no images):

| Cover kind | Drawn from | Elements |
|---|---|---|
| fire | `housing` still tinted by `room.kind` and `look.tint`; flame size from `fire.size` and `fire.intensity` | the housing still's composition, one flame group (3 tongues, blurred), a light pool, a 2 px bottom vignette |
| mix | the rain cover's sky and the fire cover's foreground | the rain cover's sky, a window frame, drops on it, and the fire cover below; a 16 px layer glyph pair top-left |
| rain | unchanged | existing `SceneArt` |

`layerLabel(mix)` and `shareText(mix)` (in `ui/prompt.ts`-style pure helpers inside `MixesSheet.tsx`/`ShareSheet.tsx`):

| Mix | `layerLabel` | `shareText` |
|---|---|---|
| rain only | place as today | "A rain scene shared from hold-please." (as today) |
| fire only | housing label ("Hearth") | "A hearth fire shared from hold-please." |
| both | "Hearth + rain" | "A hearth fire with rain, shared from hold-please." |
| fire layer, receiving server has the flag off | "Rain (fire unavailable)" | the sheet shows "This mix has a fire layer. Fire is not enabled here, so only the rain plays." |

Onboarding gets one added line under the promise when `capabilities.fire`: "Rain and fire are layers: mix them, mute one with R or F." For shared links the promise is "A rain scene shared with you." / "A fire scene shared with you." / "A mixed scene shared with you.". No extra step, no extra button.

## 8 Fuel chips

| Chip | Sets `fuel.gas`, `fuel.coal`, `fuel.electric` | Wood fraction |
|---|---|---|
| Wood | 0, 0, 0 | 1 |
| Coal | 0, 1, 0 | 0 |
| Gas | 1, 0, 0 | 0 |
| Electric | 0, 0, 1 | 0 |

| Rule | Detail |
|---|---|
| One-hot | a chip sets all three axes at once; `woodFraction = 1 − gas − coal − electric` (3.1) |
| Blends | in Advanced the three sliders blend; `clampMix` keeps the sum ≤ 1. When the blend is not a one-hot point no chip is checked and the chip row shows the caption "Blended" |
| Dampness | shown only when `woodFraction > 0.1`; with a 0.1 hysteresis (hide at ≤ 0.1, show at > 0.15) so it does not flicker while dragging a blend slider; hiding keeps the stored value |
| Wood-only controls | species chips, log size, resin, Crackle, Pop: same condition (3.6) |
| Electric | with `electric > 0.1` the Look tab shows `look.tint` as the LED colour even in Simple |
| Species chips | Mixed, Pine, Oak, Birch, Cedar, Fruit; 44 px high; only when wood > 0.1 |
| Selecting Coal or Gas from a wood scene | stores the current `moisture`, so choosing Wood again restores it |

## 9 The ten housings

![Housing chips](images/fireplace-ui/sheet-housing-chips.webp)
*The ten housing stills.*

| Chip | Id | Label | Still (viewBox 96 × 64) |
|---|---|---|---|
| 1 | `hearth` | Hearth | arch, ledge, logs |
| 2 | `stove` | Stove | iron body, glass door, pipe |
| 3 | `wall` | Wall unit | slate, blue and yellow tongues |
| 4 | `pit` | Fire pit | stone ring, night |
| 5 | `chiminea` | Chiminea | terracotta, mouth, throat |
| 6 | `camp` | Campfire | stars, trees, logs |
| 7 | `candle` | Candle | one tiny source, soft pool |
| 8 | `torch` | Torch | bracket, flutter |
| 9 | `forge` | Forge | bricks, anvil |
| 10 | `sauna` | Sauna | wood, stones, steam |

How the stills are drawn: `ui/fire/housingStills.ts` builds one SVG string per housing from code (rectangles, paths, ellipses, a shared flame helper `flame(cx, base, scale)` of three blurred teardrop tongues, and one radial "pool" gradient) once, the first time the fire tab mounts or the idle callback after startup runs, whichever comes first. Each SVG is turned into a `data:image/svg+xml` URI and cached in a module-level map; chips render `<img src=… alt="" width=72 height=48>`. No images are shipped and no canvas is used. Total work is under 5 ms. A still never animates. The paths in `docs/images/fireplace-ui/src/build.mjs` (`STILL`) are the reference drawings; port them one to one.

Chip geometry: 72 × 48 still, radius 10, label 12 px below; hit area 80 × 76. Selected: 2 px ring `#ffb15c`, glow `0 0 18px #ff9a3c55`, label `--ink`. Phone: horizontal scroller with scroll-snap and edge fade, 8 px gap. Desktop: same.

**Parameters shown per housing** (rule from 3.6):

| Parameter group | Shown when |
|---|---|
| `stove.door` | `housing = stove` only (the engine ignores it for every other housing) |
| `stove.iron`, `stove.air` | `housing ∈ {stove, sauna, forge, chiminea}` |
| Stove tab (the tab itself) | `housing ∈ {stove, sauna, forge, chiminea}`; in Simple view only for `stove` (Door) |
| `flue.*` | `housing ∈ {hearth, stove, chiminea, forge, sauna}` |
| `foley.kettle` | `housing ∈ {hearth, stove, sauna}` |
| `foley.night` | `housing ∈ {camp, pit, chiminea}` or `room.kind = outdoors` |
| `room.windowOpen` | a rain layer exists |
| `look.tint` as LED colour | `electric > 0.1` |

| Housing | Stove tab | `flue.*` | Kettle | Night |
|---|---|---|---|---|
| hearth | no | yes | yes | only if outdoors |
| stove | yes (door, iron, air) | yes | yes | only if outdoors |
| wall | no | no | no | only if outdoors |
| pit | no | no | no | yes |
| chiminea | yes (iron, air) | yes | no | yes |
| camp | no | no | no | yes |
| candle | no | no | no | only if outdoors |
| torch | no | no | no | only if outdoors |
| forge | yes (iron, air) | yes | no | only if outdoors |
| sauna | yes (iron, air) | yes | yes | only if outdoors |

Fire tab list (phone and desktop): Fire, Fuel, Sound, Stove (gated), Room, Life, Foley, Look. A hearth therefore shows seven tabs and a stove eight.

## 10 Lifecycle

| Control | Parameter | Behaviour |
|---|---|---|
| Mode chips | `life.mode` | Tended (repeating cycles), Steady (constant level), Sleep (one burn-down to embers) |
| Sleep timer chips | `prefs.sleepMin`, `life.sleepMin` | Off, 30 min, 1 h, 2 h, Custom |
| Scrubber | derived | draws the burn curve for the next hours |
| Dim | `prefs.dim` | toggle next to the timer |

**Sleep timer.** Picking a duration `N` sets `prefs.sleepMin = N` (the existing whole-mix fade-out at the end, also shown by the transport's moon `SleepChip`), `life.sleepMin = N` (clamped to 10..480; the fade keeps the unclamped value) and `life.mode = "sleep"`. The caption reads "Burns down to embers over 60 min, then the mix fades." Off sets `prefs.sleepMin = 0` and leaves the mode alone (sleep mode without a timer burns down and stays at embers). Custom opens a number field, 10..480 min, step 5. Choosing Tended or Steady does not clear the timer: the fade still happens at `prefs.sleepMin`. The fire itself never fades (5.3); the fade is the mix-wide one.

![Lifecycle scrubber](images/fireplace-ui/phone-3-lifecycle.webp)
*Scrubber with the playhead mid-scrub; sleep timer and foley below.*

### 10.1 The scrubber

| Item | Value |
|---|---|
| Component | `LifecycleScrubber`, `ui/fire/LifecycleScrubber.tsx`; draws an SVG, no canvas. Phone 340 × 132, desktop 396 × 96, 12 px padding |
| Source | `fireDirector(slice, fromSec, durSec)` called locally through `sampleBurn` in `ui/fire/burnCurve.ts`, the same function the engine and server use (5.6); nothing is simulated in the UI |
| Inputs | slice fields hashed by `fireSliceHash`: `seed`, `life.mode`, `life.start`, `life.arcMin`, `life.logs`, `life.collapse`, `life.sleepMin`, `fire.size`, `fuel.logSize`, `fuel.moisture`, `foley.*`, `fire.housing`; plus `fromSec` = the scene clock now rounded down to 300 s, and, for `sleep`, the user's current `fire.intensity` as `I0` |
| Horizon | `tended` and `steady`: 2 h (about 5 cycles at the default 25 min). `sleep`: `life.sleepMin × 1.25` minutes, at most 8 h |
| Sampling | one point per `horizon / 240` seconds rounded to 5 s (2 h = 30 s; 8 h = 120 s), taken from the 1 Hz `burn` curve (value at the bin centre); at most 240 points. Chunks are 300 s; the call for 2 h is 24 chunks (≤ 2 ms each, F2 budget) run one chunk per `requestIdleCallback` |
| Recompute | when `fireSliceHash` or the seed changes, debounced 250 ms after the last change; never when other parameters change (the slice excludes them); also when the playhead nears the window end (re-anchors at now) |
| Cache | memoised by `sliceHash + fromSec + horizon`; drawn from the previous result while a recompute runs |
| Drawn | a filled area under the burn curve (gradient `#ff9a3c55 → #ff9a3c00`), the curve (2 px, `#ffb15c`), five vertical grid lines (opacity 0.08) with time labels (12 px: now, +30 min, +1 h, +1 h 30, +2 h), no y axis labels (0..1) |
| Event ticks | `logAdded`: filled circle 6 px on the curve, with a label "log added" on the first two in the window; `collapse`: 8 px tick under the curve; `poker`, `flare`, `ignite`: 1 px ticks above the baseline; `kettle` and `purr`: 3 px bars along the baseline for their duration. Labels are dropped when closer than 56 px to the previous label. |
| Phase labels | along the top, 11 px small caps: **kindle** (cycle 0 with `life.start = kindle`: phase 0 to the ignition), **roar** (growing and roaring, φ 0 – 0.28), **embers** (φ ≥ 0.9, or in `sleep` where `burn` < 0.15); steady and burn-down are tinted bands (opacity 0.06) without labels. `steady` mode draws only the flat line and drift; no labels |
| Playhead | 1.5 px line `#fff6e6`, 22 px knob on the curve, 44 × 44 hit target, advances in real time from the left edge; the window re-anchors at now when it reaches the right edge |
| Scrub | pointer drag or keys move the playhead without changing the sound; a readout above it shows "+43 min · Burn-down · 42 %". On release (or `Enter`) the engine jumps there: `EngineHost.seekFire(sec)` restarts the engine at `startSec` and re-primes the fire and rain timelines there (the mid-run join contract of 5.6; the engine has one scene clock, so a mix's rain director moves with the fire) and the picture crossfades over 600 ms. `Escape` cancels and returns the playhead to now. Releasing within 3 px of now does nothing. `seekFire` is a small shared edit of `audio/EngineHost.ts`. |
| Keyboard | the playhead is `role="slider"` `aria-label="Fire timeline"`, `aria-valuemin 0`, `aria-valuemax <horizon s>`, `aria-valuenow <offset s>`, `aria-valuetext="In 43 minutes, burn-down, burn 42 percent"`; `ArrowLeft/Right` ±1 sample, `PageUp/Down` ±10 min, `Home` now, `End` window end, `Enter` jump, `Escape` cancel |
| Text alternative | a visually hidden ordered list under the SVG: "Roars in 12 min", "Log added in 25 min", "Embers in 1 h 35" (events and phases in time order, at most 12) |
| Reduced motion | the playhead moves in 1 s steps and the curve is redrawn without transition |
| Empty or failed | if `sampleBurn` throws (version mismatch, `fv`), the area shows "Timeline unavailable" and the controls keep working; the scrubber never blocks playback |

```mermaid
flowchart TD
  A[Life tab mounts or slice changes] --> B{sliceHash or seed changed?}
  B -- no --> C[Use cached samples]
  B -- yes --> D[Wait 250 ms for more changes]
  D --> E[For each 300 s chunk in the horizon: fireDirector in an idle callback]
  E --> F[Downsample burn to at most 240 points, collect events and phases]
  F --> G[Draw area, curve, ticks, phase labels]
  C --> G
  G --> H[Playhead follows scene clock]
  H --> I{User drags or presses keys?}
  I -- no --> H
  I -- yes --> J[Preview: move playhead, show time, phase, burn]
  J --> K{Release or Enter?}
  K -- Escape --> H
  K -- yes --> L[seekFire startSec, crossfade 600 ms]
  L --> M[Re-anchor window at now]
  M --> H
  H --> N{Playhead at window end?}
  N -- yes --> M
```

## 11 Foley toggles

Five toggle buttons, 44 px high, pill radius, icon + label; pressed = ember fill. A toggle sets the parameter to the stated default level, a second press sets it to 0. The level is not exposed in Simple; in Advanced a slider appears under the pressed toggle (0..1).

| Toggle | Parameter | On value | Shown when | Note |
|---|---|---|---|---|
| Poker | `foley.poker` | 0.5 | always | a poker silhouette stirs the logs |
| Kettle | `foley.kettle` | 0.5 | `housing ∈ {hearth, stove, sauna}` | hidden otherwise; a stored value is kept |
| Clock | `foley.clock` | 0.4 | always | clock face only in the living-room backdrop |
| Cat purr | `foley.purr` | 0.4 | always | |
| Night | `foley.night` | 0.5 | `housing ∈ {camp, pit, chiminea}` or `room.kind = outdoors` | crickets and owl |

Each button: `aria-pressed`, name "Poker". Toggles that change the director slice (`foley.*` is in the slice) redraw the scrubber (new poker, kettle and purr marks). Hidden toggles are removed from the DOM, not just from view. Layout: phone wraps in rows of 3 (≥ 104 px wide each), desktop one row.

## 12 Surprise me

| Item | Behaviour |
|---|---|
| Action | draws `generateFire(seed)` (client-side, no LLM) with `seed = crypto.getRandomValues(new Uint32Array(1))[0]` |
| Target | replaces the fire layer's params and sets the mix name to the generated name ("Amber Hearth"); if no fire layer exists it adds one at 0 dB and keeps the rain layer; a fire-only mix stays fire-only |
| Kept | gains, mute, solo, shared groups, and `prefs.advanced`; the scene seed for the director changes with the draw |
| Seed display | a caption under the button: "Seed 482913" with a Copy button (44 px); the seed is saved with the layer so saving or sharing reproduces it |
| Announce | `notice` "Surprise: Amber Hearth, stove, oak" |
| Undo | a toast for 8 s ("Surprise 482913 · Undo"); Undo restores the previous fire layer (params, name, seed). Up to 5 draws are kept; Undo walks back one draw per press. A new manual edit clears the stack. |
| Where | action row of every fire tab and the "Scenes" heading row; hidden when `capabilities.fire` is false |
| Keyboard | `Enter` / `Space`; no global shortcut |
| Reduced motion | no spin animation on the dice icon |

## 13 Prompt bar fire examples

With `capabilities.fire`, `PromptBar` appends five fire examples after the existing rain examples in the same horizontal chip strip; the examples that match the current layers come first (fire examples first when a fire layer exists, otherwise rain examples first). Chips are 44 px high.

| # | Example chip text |
|---|---|
| 1 | slow oak fire in a stone hearth with rain on the window |
| 2 | cosy wood stove in a cabin, door half open, wind in the chimney |
| 3 | campfire at night with crickets and a far owl |
| 4 | quiet gas fire in a modern flat, no crackle |
| 5 | dying embers, I want to sleep in an hour |

| Item | Rule |
|---|---|
| Request | `POST /api/nl` carries the current layers so the model edits, not only creates: with the flag on the body is `{prompt, mix}` where `mix = composeMix(scene, layers)`; with the flag off or no fire layer it stays `{prompt, scene}` as today |
| Response | `{rain?, fire?, shared, name, notes}` passes through `clampMix`; the preview lists layer-level changes first ("Adds fire layer", "Fire: housing hearth → stove") then parameter changes as today |
| Fire dropped | when the server drops a fire layer (flag off) the preview shows the server's note and the Apply button applies the rain part |
| Privacy | the existing `promptPrivacy` setting and the 8 KB cap are unchanged |

## 14 Empty and error states

![Empty and error states](images/fireplace-ui/sheet-empty-error-states.webp)
*Empty and error states: inline in the panel or the picture, never modal. Sound is never blocked by a visual failure.*

| State | Trigger | UI | Action |
|---|---|---|---|
| Flag off | `capabilities.fire = false` | rain-only UI exactly as before; no strip, no chips, no fire tabs, no onboarding line, `f` and `r` unbound, example chips unchanged | – |
| Config fetch failure | `GET /api/config` fails, times out (3 s) or returns bad JSON | treated as flag off; a one-line inline notice in the panel header "Couldn't check fire support. Showing rain. Fire controls are unavailable." | Retry button (44 px) refetches; success mounts the strip without a reload |
| No WebGL2 | context creation fails | `fallback.ts` CSS scene (gradient room art, a radial glow driven by `burn`, a few CSS embers) still publishes `--fire-light` at 4 Hz; a notice "Showing the simple picture. Sound is unaffected." | Dismiss (remembered for the session) |
| `at_capacity` | `/stream/:id` or background mode returns 503 | `streamNotice` "The server is full right now." with a countdown button "Retry in 30" taken from the `Retry-After` header (30 by default, counts down, enabled at 0); local playback continues | Retry, "Play in the browser" (sets background to local) |
| `feature_disabled` | `POST /api/scenes` returns 400 | toast "This server can't save fire scenes yet." | "Save without fire": removes the fire layer, resets the rain gain to 0 dB and mute/solo off (so `lowerToV1` succeeds), then saves; Cancel |
| Preset missing | a `preset` id, a saved mix or a link names a preset not in `listPresets()` | the scene loads from its own params; no card is selected; toast "That preset isn't available any more." | – |
| Stream unavailable for fire | background streaming with a mix that has an unmuted fire layer while the flag is off or the server refuses | `streamNotice` "Fire isn't available in background streaming here. Playing in the browser." and the mode stays local | – |
| Shared link with fire, flag off | the mix has a fire layer, `capabilities.fire = false` | the rain part loads; onboarding promise "A rain scene shared with you."; share sheet note (section 7) | – |
| Empty mixes | no saved mixes | existing empty text plus "Add a fire layer to start a mix." when `capabilities.fire` | Opens Add layer |
| Timeline unavailable | `sampleBurn` fails | section 10 | – |

Every message is inline text with `role="status"` (or `notice`), 13 px, never a blocking dialog; each names the cause and offers at most one primary action.

## 15 Design tokens

Existing tokens in `ui/Player.module.css` stay (`--ink`, `--muted`, `--dim`, `--line`, `--edge`, `--glass`, `--serif`, `--sans`, `--fast`, `--medium`, `--slow`, `--ease`, `--target`). The fire-lit palette is scoped to `.app[data-lit="fire"]` in `ui/Lit.module.css`.

### 15.1 Fire-lit palette

| Token | Hex | Use | Contrast on `#1a0f0a` |
|---|---|---|---|
| `--fire-light` (base) | `#ffb15c` | borders, glows, accents (runtime value) | 10.5:1 |
| `--lit-ink` | `#fff3e4` | text | 17.2:1 |
| `--lit-muted` | `#e2cdb8` | secondary text | 12.2:1 |
| `--lit-dim` | `#b89c84` | captions, units | 7.3:1 |
| `--lit-glass-top` | `#24150ed9` | panel gradient top | – |
| `--lit-glass-bottom` | `#0d0806ea` | panel gradient bottom | – |
| `--ember-hi` | `#ffe3b8` | selected chip gradient start | – |
| `--ember-mid` | `#ffb15c` | selected chip gradient end, slider thumb ring | – |
| `--ember-ink` | `#2a1308` | text on selected chips | 9.8:1 on `#ffb15c` |
| `--ember-edge` | `#ffd9a0` | high-contrast borders | – |
| `--ember-glow` | `#ff9a3c55` | chip and thumb glow | – |
| `--slider-fill` | `#c4461a → #ff9a3c → #ffd9a0` | slider range gradient | – |
| `--therm-fill` | `#b8300a → #ff7a1f (40 %) → #ffd36b (80 %) → #fff6d8` | thermometer fill (bottom to top) | – |
| `--solo` | `#fff6e6` | solo ring | – |
| `--rain-tile` / `--rain-ink` | `#8fb4e026` / `#b4d0f0` | rain lane | – |
| `--room-bg` | `#0a0605` | picture fallback | – |

Mint tokens apply when the panel is not lit.

### 15.2 Shape, blur and type

| Token | Value |
|---|---|
| Panel radius | 28 desktop, 26 phone sheet top corners |
| Radius | lane 16, card 16, icon tile 12, housing still 10, chip pill (999), M/S button 9, popover 18, toast 14 |
| Blur | panel `blur(28px) saturate(1.4)`; brand chip and hint pills `blur(16px)`; popover `blur(24px)` |
| Borders | 1 px `color-mix(--fire-light 42 %)`, 1.5 px dashed for add lane, 2 px focus ring `--ember-edge` offset 2 |
| Title | serif 26 / 30, weight 500 (scene name) |
| Section label | sans 11 px, uppercase, letter-spacing 0.2 em, `--lit-dim` |
| Chip, button | sans 13.5 px / 650 (buttons 14 px) |
| Slider label, value | sans 13 px and 13 px tabular |
| Caption, hint | sans 12 px |
| Card sub-label | sans 11.5 px |
| Scrubber labels | sans 11 / 12 px |

### 15.3 Spacing, targets and motion

| Token | Value |
|---|---|
| Panel padding | 8 14 14 (phone), 10 18 18 (desktop) |
| Gaps | chips 6 (rows 8), sections 11, lanes 8 |
| Hit target | 44 × 44 minimum for every control (chips 44 high, M/S 30 visible in a 44 hit area, slider thumbs 44 hit area) |
| Thermometer | 54 wide, thumb 26 × 22 in a 54 × 44 hit area |
| `--fast` | 140 ms, `ease-out`: chip state, toggle, hover |
| `--medium` | 280 ms, `--ease` (cubic-bezier(0.22, 1, 0.36, 1)): popover, panel width, tab content |
| `--slow` | 560 ms, `--ease`: picture crossfade after scrub, panel rise |
| Sheet snap | 440 ms `--ease` (existing) |
| `--fire-light` | 250 ms linear |
| Thermometer fill | 80 ms linear (follows the thumb) |
| Playhead | no easing while dragging; 1 s linear steps while playing |
| Reduced motion | all of the above 0 ms except `--fire-light` (1 s) |

## 16 Accessibility checklist

| # | Check | How to verify |
|---|---|---|
| 1 | Every gesture has a keyboard path and a slider (section 4) | `gestures.test.ts` maps each key to the same `setFireParam` call; manual keyboard pass |
| 2 | Hit targets ≥ 44 × 44 px (**Tap targets**: chips are drawn 38–44 px high, and every one has a 44 px minimum hit area through padding or a `::before` expansion; the small toggle pill and the M / S buttons work the same way) | Playwright check on every `button`, `[role=radio]`, `[role=slider]` at 390 × 844 and 1440 × 900 |
| 3 | Text contrast ≥ 4.5:1 (≥ 7:1 for body in the lit palette, table 15.1), also in dim mode | `axe` plus a unit check of the token pairs |
| 4 | Focus visible: 2 px `--ember-edge` ring, never removed | screenshot test |
| 5 | Focus order follows section 3.2; popovers trap focus and return it on `Escape` | manual and `testing-library` |
| 6 | Roles: chip rows `radiogroup` / `radio`, toggles `button` + `aria-pressed`, tabs `tablist` / `tab` / `tabpanel`, sliders with `aria-valuetext` and units | `axe`, unit tests per component |
| 7 | Colour is never the only signal: selected chips have a check icon in high-contrast, muted lanes say "muted", solo says "solo" | visual check with `forced-colors` |
| 8 | Live announcements through the existing `notice` region: mute, add, remove, surprise, errors | unit test on the store |
| 9 | `prefers-reduced-motion`, `prefers-contrast`, `forced-colors` honoured (section 5) | Playwright with `emulateMedia` |
| 10 | Flash limit ≤ 3 per second, ≤ 10–15 % luminance, no saturated red | `litPanel.test.ts` (section 5) |
| 11 | Scrubber has a text alternative and keyboard operation | unit test of the hidden list; keyboard pass |
| 12 | Gestures are not the only way to change the scene on touch: sliders are always in the tabs | manual |
| 13 | No time limits: toasts with Undo stay 8 s but Undo is also available through the layer list | manual |
| 14 | Screen reader pass: VoiceOver on iOS (portrait) and NVDA on desktop for the Fire tab and Life tab | recorded in the PR |
| 15 | Rain-only UI is pixel-identical with the flag off | screenshot test, tolerance 0 |

## 17 Implementation order and checklist

### 17.1 F15a (layers and carousel)

Files F15a owns: `ui/{GlassPanel,PresetCarousel,SceneArt,MixesSheet,ShareSheet,Onboarding,LayerStrip,ScenePicker}.tsx`, `ui/tabs.ts`, `ui/Lit.module.css`, `App.tsx` keys, and the stubs `ui/fire/*.tsx` (so F15b adds no registry lines). Shared edits (small PRs titled "shared edit"): `state/store.ts` (fields of 3.1 that are missing), `state/persist.ts` (`prefs.advanced`, `prefs.dim`, `prefs.hintsSeen`).

| Step | Work | Files | Done when |
|---|---|---|---|
| 1 | `capabilities` fetch at startup (3 s timeout), store fields, selectors | `state/store.ts` | flag off or failed fetch = today's UI, pixel-identical |
| 2 | `tabs.ts` registry: `TabDef {id, layer, label, when, Content}`, rain tabs from `ui/groups.ts` unchanged, fire tabs pre-registered as `lazy(() => import("./fire/<Name>Tab"))` with stub files | `ui/tabs.ts`, `ui/fire/*Tab.tsx` stubs, `ui/groups.ts` (fire groups added to `layout`, unknown groups still fall back to "Advanced") | `GlassPanel` renders tabs from `tabsFor(ctx)`; rain tabs identical |
| 3 | `GlassPanel` uses the registry; layer strip slot above the tabs; `data-lit` attribute; `Lit.module.css` with `@property --fire-light` | `ui/GlassPanel.tsx`, `ui/Lit.module.css` | panel lights from `--fire-light` set by hand in devtools |
| 4 | `LayerStrip`, `LayerLane`, `AddLayerPopover`, `LayerPopover`, all states of section 6 | `ui/LayerStrip.tsx` | every row of the section 6 table has a test |
| 5 | `PresetCarousel` filter prop, `ScenePicker`, apply rules of section 7 | `ui/PresetCarousel.tsx`, `ui/ScenePicker.tsx` | filter chips hidden with flag off |
| 6 | `SceneArt` fire and mix covers; `layerLabel`; `shareText`; labels in `MixesSheet` and `ShareSheet` | `ui/SceneArt.tsx`, `ui/MixesSheet.tsx`, `ui/ShareSheet.tsx` | screenshots of the carousel at both sizes |
| 7 | Keys `f` and `r`, `[` `]` by kind, `FireOverlay` mount behind the flag | `App.tsx` | keyboard tests; keys unbound with flag off |
| 8 | Onboarding line and shared-link promise | `ui/Onboarding.tsx` | flag off text unchanged |
| 9 | Error states of section 14 that belong to layers: config failure, preset missing, `feature_disabled`, `at_capacity` countdown, stream notice | `App.tsx`, `ui/GlassPanel.tsx`, `ui/MixesSheet.tsx` | each state reproduced in a test |
| 10 | Screenshots: phone and desktop, flag on and off; a11y checks 2, 4, 5, 6, 15 | – | gate: rain-only pixel-identical |

### 17.2 F15b (fire controls)

Files F15b owns: `ui/fire/*` (replacing the stubs) and `ui/PromptBar.tsx`. Shared edit: `audio/EngineHost.ts` `seekFire(sec)`.

| Step | Work | Files | Done when |
|---|---|---|---|
| 1 | `useFireParam`, `ParamSlider` (linear and log), `ChipRow`, `AdvancedToggle`, `gating.ts` | `ui/fire/` | `gating.test.ts` covers every row of 3.6 and section 9 |
| 2 | Fire tab (overview), Fuel tab with `FuelChips`, Room tab | `ui/fire/FireTab.tsx`, `FuelTab.tsx`, `RoomTab.tsx`, `FuelChips.tsx` | Simple view of section 2.4 complete |
| 3 | `housingStills.ts` and `HousingChips` | `ui/fire/` | ten stills match `sheet-housing-chips.webp` |
| 4 | `Thermometer`, `useFireGestures`, `FireOverlay` | `ui/fire/` | section 4 table passes `gestures.test.ts`; hints |
| 5 | Sound, Stove, Look tabs; Advanced view of every tab with all 42 parameters reachable | `ui/fire/*Tab.tsx` | a test lists all `FIRE_PARAMS` ids and finds each in some tab (or hidden by a gating rule) |
| 6 | `burnCurve.ts`, `LifecycleScrubber`, `SleepTimer`, Life tab | `ui/fire/` | scrubber matches `fireDirector` output at a fixed seed (golden points); seek works at `s = 3600` |
| 7 | `FoleyToggles`, Foley tab, Dim toggle | `ui/fire/` | gated toggles removed from the DOM |
| 8 | `SurpriseMe` with seed, undo, announcements | `ui/fire/SurpriseMe.tsx` | undo restores exactly the previous layer |
| 9 | Prompt bar examples and `mix` in the request | `ui/PromptBar.tsx`, `ui/prompt.ts` diff lines for layers | request shape tested |
| 10 | Screenshots at 390 × 844 and 1440 × 900 for each tab, Advanced view, reduced motion; a11y checks 1, 3, 7–14 | – | keyboard path for every gesture |

## 18 Mermaid diagram sources

The two diagrams above (layer strip states in section 6, scrubber flow in section 10) are mermaid sources in fenced blocks. They are not rendered into images; keep them in sync with the tables next to them.

## Appendix: critic scores

Independent vision-critic scores for the premium-look rubric (0–10, gate ≥ 7), last pass. The static mockups are flat SVG; the real WebGL fire (F16–F24) is what has to carry the "astonishing" bar, and F15a/F15b are checked against the 7.9 rubric in a real browser.

| Mockup | Score | Notes |
|---|---|---|
| `phone-1-simple.webp` | 6.5 | Below the gate: flat vector flame; layout and contrast fixed |
| `phone-2-layers-picker.webp` | 7 | Layer and carousel contrast fixed |
| `phone-3-lifecycle.webp` | 8 | |
| `phone-4-advanced.webp` | 7 | Read-only derived slider is hatched with an AUTO badge |
| `desktop-1-fire-rain.webp` | 8 | |
| `sheet-layer-states.webp` | 7–8 | Clarity 8 |
| `sheet-housing-chips.webp` | 7 | |
| `sheet-empty-error-states.webp` | 7–8 | Clarity 8 |

Regenerating the mockups: `node docs/images/fireplace-ui/src/build.mjs [outDir]`. The script renders with Playwright, which it loads from a path that is hard-coded at the top of the file (`createRequire(...)`); change that path to a `package.json` that has `playwright` installed.
