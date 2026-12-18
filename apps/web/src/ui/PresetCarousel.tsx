// Scene selection and horizontally snapping preset cards.
import { createDefaultScene, PARAMS, PRESETS } from "@hold-please/scene";
import { loadScene } from "../audio/EngineHost";
import { player } from "../state/store";
import { Icon } from "./Icon";
import s from "./Player.module.css";
import { SceneArt } from "./SceneArt";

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
export function cycle(direction: number) {
  const index = presets.findIndex(([id]) => id === player.getState().preset);
  select(
    (Math.max(direction < 0 ? 0 : -1, index) + direction + presets.length) %
      presets.length,
  );
}
// Scrolls only the card strip, so selecting never moves the sheet or page.
function reveal(preset: string) {
  const card = document.getElementById(`preset-${preset}`);
  const strip = card?.parentElement;
  if (!card || !strip) return;
  const c = card.getBoundingClientRect();
  const r = strip.getBoundingClientRect();
  const pad = 12;
  const left =
    c.left < r.left + pad
      ? c.left - r.left - pad
      : c.right > r.right - pad
        ? c.right - r.right + pad
        : 0;
  if (left)
    strip.scrollBy({
      left,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
}
function select(index: number) {
  const [preset, scene] = presets[index];
  player.setState({ preset, scene, notice: `Scene loaded: ${scene.name}` });
  loadScene();
  reveal(preset);
}
export function PresetCarousel() {
  const active = player((s) => s.preset);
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
      <div className={s.cards}>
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
