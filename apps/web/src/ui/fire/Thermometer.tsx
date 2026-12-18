// The fire intensity slider in the picture or the panel.
import { FIRE_PARAMS } from "@hold-please/scene";
import type { CSSProperties, KeyboardEvent } from "react";
import { player, setParam } from "../../state/store";
import { editing } from "../tabs";
import s from "./FireOverlay.module.css";

export function Thermometer({ inline = false }: { inline?: boolean }) {
  const editingRain = editing((s) => s.layer === "rain");
  const hasRain = player((s) => !!s.layers.rain);
  const label = editingRain && hasRain ? "Fire intensity" : "Intensity";
  const value = player(
    (state) =>
      state.layers.fire?.params.fire.intensity ??
      FIRE_PARAMS.fire.intensity.default,
  );
  const percent = Math.round(value * 100);
  const percentage = `${percent}%`;
  function key(e: KeyboardEvent<HTMLInputElement>) {
    const changes: Record<string, number> = {
      ArrowUp: 0.01,
      ArrowRight: 0.01,
      ArrowDown: -0.01,
      ArrowLeft: -0.01,
      PageUp: 0.1,
      PageDown: -0.1,
      Home: -1,
      End: 1,
    };
    if (!Object.hasOwn(changes, e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    setParam(
      "fire.intensity",
      Math.min(
        1,
        Math.max(0, Math.round((value + changes[e.key]) * 100) / 100),
      ),
    );
  }
  return (
    <label
      className={inline ? s.inline : s.therm}
      style={{ "--level": percentage } as CSSProperties}
    >
      <span>{inline ? label : "Intensity"}</span>
      <strong>{percentage}</strong>
      <span className={s.track} aria-hidden="true">
        <i />
        <b />
      </span>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={percent}
        aria-label={label}
        aria-valuetext={`${percent} percent`}
        aria-orientation={inline ? "horizontal" : "vertical"}
        onKeyDown={key}
        onChange={(e) =>
          setParam("fire.intensity", e.currentTarget.valueAsNumber / 100)
        }
        onDoubleClick={() =>
          setParam("fire.intensity", FIRE_PARAMS.fire.intensity.default)
        }
      />
    </label>
  );
}
