// Scene selection and horizontally snapping preset cards.
import { createDefaultScene, PARAMS, PRESETS } from "@hold-please/scene";
import { type ReactNode, useLayoutEffect } from "react";
import { loadScene } from "../audio/EngineHost";
import { fireAvailable, player } from "../state/store";
import { Icon } from "./Icon";
import s from "./Player.module.css";
import { SceneArt } from "./SceneArt";
import {
  FILTERS,
  pickPatch,
  presetCaption,
  presetsFor,
  type SceneFilter,
  stepPreset,
} from "./scenes";
import { useEdgeFade } from "./useEdgeFade";

const base = createDefaultScene(0);
const surfaces = Object.keys(
  PARAMS.surfaces,
) as (keyof typeof PARAMS.surfaces)[];
const presets = Object.entries(PRESETS).filter(([, scene]) =>
  surfaces.every(
    (key) =>
      PARAMS.surfaces[key].available ||
      scene.surfaces[key] === base.surfaces[key],
  ),
);
const places: Record<string, string> = {
  open: "Outdoors",
  indoors: "Indoors",
  tent: "Tent",
  car: "Car",
  porch: "Porch",
};
// Applies a picked preset with the layer rules; true when it applied.
export function pick(id: string) {
  const patch = pickPatch(player.getState(), id);
  if (!patch) return false;
  player.setState(patch);
  loadScene();
  return true;
}
export function cycle(direction: number, filter?: SceneFilter) {
  const state = player.getState();
  if (fireAvailable(state)) {
    const next = stepPreset(state, direction, filter);
    if (next) pick(next.id);
    return;
  }
  const index = presets.findIndex(([id]) => id === player.getState().preset);
  select(
    (Math.max(direction < 0 ? 0 : -1, index) + direction + presets.length) %
      presets.length,
  );
}
// Scrolls only the card strip, so selecting never moves the sheet or page.
export function reveal(preset: string) {
  const card = document.getElementById(`preset-${preset}`);
  const strip = card?.parentElement;
  if (!card || !strip) return;
  const c = card.getBoundingClientRect();
  const r = strip.getBoundingClientRect();
  strip.scrollTo({
    left: strip.scrollLeft + c.left - r.left + (c.width - r.width) / 2,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
}
function select(index: number) {
  const [preset, scene] = presets[index];
  player.setState({ preset, scene, notice: `Scene loaded: ${scene.name}` });
  loadScene();
}
export function PresetCarousel({
  filter,
  tools,
  chips,
}: {
  filter?: SceneFilter;
  tools?: ReactNode;
  chips?: ReactNode;
}) {
  const cards = useEdgeFade();
  const active = player((s) => s.preset);
  useLayoutEffect(() => reveal(active), [active]);
  if (filter) {
    const list = presetsFor(filter);
    const filterName = FILTERS.find((f) => f.id === filter)?.label ?? filter;
    return (
      <section aria-labelledby="presets-title" className={s.scenes}>
        <div className={s.heading}>
          <h2 id="presets-title">Scenes</h2>
          <div>
            {tools}
            <button
              type="button"
              aria-label="Previous scene"
              onClick={() => cycle(-1, filter)}
            >
              <Icon name="prev" />
            </button>
            <button
              type="button"
              aria-label="Next scene"
              onClick={() => cycle(1, filter)}
            >
              <Icon name="next" />
            </button>
          </div>
        </div>
        {chips}
        {list.length ? (
          <div ref={cards} className={s.cards}>
            {list.map((preset) => (
              <button
                id={`preset-${preset.id}`}
                key={preset.id}
                type="button"
                aria-pressed={preset.id === active}
                aria-label={`${preset.name}, ${preset.kind === "mix" ? "mix" : preset.kind}`}
                onClick={() => pick(preset.id)}
              >
                <SceneArt preset={preset.id} />
                <strong>{preset.name}</strong>
                <small>{presetCaption(preset)}</small>
              </button>
            ))}
          </div>
        ) : (
          <p role="status">No scenes yet in {filterName}.</p>
        )}
      </section>
    );
  }
  return (
    <section aria-labelledby="presets-title" className={s.scenes}>
      <div className={s.heading}>
        <h2 id="presets-title">Scenes</h2>
        <div>
          <button
            type="button"
            aria-label="Previous scene"
            onClick={() => cycle(-1)}
          >
            <Icon name="prev" />
          </button>
          <button
            type="button"
            aria-label="Next scene"
            onClick={() => cycle(1)}
          >
            <Icon name="next" />
          </button>
        </div>
      </div>
      <div ref={cards} className={s.cards}>
        {presets.map(([id, scene], i) => (
          <button
            id={`preset-${id}`}
            key={id}
            type="button"
            aria-pressed={id === active}
            onClick={() => select(i)}
          >
            <SceneArt preset={id} />
            <strong>{scene.name}</strong>
            <small>
              {places[scene.env.listener] ?? scene.env.listener} ·{" "}
              {scene.rain.intensity < 0.35
                ? "light rain"
                : scene.rain.intensity > 0.7
                  ? "heavy rain"
                  : "steady rain"}
            </small>
          </button>
        ))}
      </div>
    </section>
  );
}
