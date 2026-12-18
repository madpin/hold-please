// Scene picker: filter chips (All, Rain, Fire, Mixes), Surprise me and the preset carousel.
import { useId, useState } from "react";
import { loadScene } from "../audio/EngineHost";
import { player } from "../state/store";
import { PresetCarousel, reveal } from "./PresetCarousel";
import s from "./ScenePicker.module.css";
import { FILTERS, type SceneFilter, surprisePatch } from "./scenes";

export function surprise() {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const patch = surprisePatch(player.getState(), seed);
  if (!patch) return;
  player.setState(patch);
  loadScene();
}

export function ScenePicker() {
  const [filter, setFilter] = useState<SceneFilter>("all");
  const name = useId();
  return (
    <PresetCarousel
      filter={filter}
      tools={
        <button type="button" className={s.surprise} onClick={surprise}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16">
            <rect
              x="4"
              y="4"
              width="16"
              height="16"
              rx="4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            />
            <circle cx="9" cy="9" r="1.4" fill="currentColor" />
            <circle cx="15" cy="15" r="1.4" fill="currentColor" />
            <circle cx="15" cy="9" r="1.4" fill="currentColor" />
            <circle cx="9" cy="15" r="1.4" fill="currentColor" />
          </svg>
          Surprise me
        </button>
      }
      chips={
        <fieldset className={s.chips}>
          <legend>Show</legend>
          {FILTERS.map(({ id, label }) => (
            <label key={id}>
              <input
                type="radio"
                name={name}
                value={id}
                checked={id === filter}
                onChange={() => {
                  setFilter(id);
                  requestAnimationFrame(() => reveal(player.getState().preset));
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
      }
    />
  );
}
