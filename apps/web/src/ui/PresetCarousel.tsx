// Scene selection and horizontally snapping preset cards.
import { createDefaultScene, PARAMS, PRESETS } from "@hold-please/scene";
import { loadScene } from "../audio/EngineHost";
import { player } from "../state/store";
import { palette } from "../visuals/params";
import { Icon } from "./Icon";
import s from "./Player.module.css";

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
export function cycle(direction: number) {
  const index = presets.findIndex(([id]) => id === player.getState().preset);
  select(
    (Math.max(direction < 0 ? 0 : -1, index) + direction + presets.length) %
      presets.length,
  );
}
function select(index: number) {
  const [preset, scene] = presets[index];
  player.setState({ preset, scene, notice: `Scene loaded: ${scene.name}` });
  loadScene();
  document
    .getElementById(`preset-${preset}`)
    ?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
export function PresetCarousel() {
  const active = player((s) => s.preset);
  return (
    <section aria-labelledby="presets-title">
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
        {presets.map(([id, scene], i) => {
          const c = palette(scene.visual.timeOfDay).map((n) =>
            Math.round(n * 255),
          );
          return (
            <button
              id={`preset-${id}`}
              key={id}
              type="button"
              aria-pressed={id === active}
              onClick={() => select(i)}
              style={{
                backgroundImage: `linear-gradient(0deg,#0b1925 0%, #0c202bd4 63%,transparent),radial-gradient(ellipse at ${24 + 11 * (i % 6)}% 0%,#d1e6ceaa,transparent 52%),radial-gradient(ellipse at ${(17 * i) % 95}% 0%, rgb(${c.slice(3).join(" ")}), transparent 90%), linear-gradient(155deg,rgb(${c.slice(0, 3).join(" ")}),#102026)`,
              }}
            >
              <strong>{scene.name}</strong>
              <small>
                {scene.env.listener} ·{" "}
                {scene.rain.intensity < 0.35
                  ? "Light rain"
                  : scene.rain.intensity > 0.7
                    ? "Heavy rain"
                    : "Steady rain"}
              </small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
