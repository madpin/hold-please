// Sleep duration picker and remaining playback time.

import { useEffect, useState } from "react";
import { remaining } from "../audio/EngineHost";
import { player, prefer } from "../state/store";
import { quantity } from "../units";
import { Icon } from "./Icon";
import s from "./Player.module.css";
export function SleepChip() {
  const min = player((s) => s.prefs.sleepMin),
    playing = player((s) => s.playing);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!min || !playing) return;
    const id = setInterval(() => tick((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, [min, playing]);
  const seconds = Math.ceil(playing ? remaining() : min * 60);
  return (
    <label className={s.sleep}>
      <Icon name="moon" />
      <span data-off={!min}>
        {min
          ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
          : "Sleep"}
      </span>
      <select
        aria-label="Sleep timer"
        value={min}
        onChange={(e) => prefer({ sleepMin: Number(e.target.value) })}
      >
        {[0, ...Array.from({ length: 476 }, (_, i) => i + 5)].map((v) => (
          <option key={v} value={v}>
            {v ? quantity(v, "min") : "Off"}
          </option>
        ))}
      </select>
    </label>
  );
}
