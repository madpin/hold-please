import { useEffect, useState } from "react";
import { remaining } from "../../audio/EngineHost";
import { player, prefer, setParam } from "../../state/store";
import { ChipGroup, Section } from "./controls";
import s from "./Life.module.css";

const presets = [0, 30, 60, 120];
const options = [
  { value: "0", label: "Off" },
  { value: "30", label: "30 min" },
  { value: "60", label: "1 h" },
  { value: "120", label: "2 h" },
  { value: "custom", label: "Custom" },
];

function applyTimer(minutes: number) {
  if (minutes) {
    setParam("life.sleepMin", Math.max(10, Math.min(480, minutes)));
    setParam("life.mode", "sleep");
  }
  prefer({ sleepMin: minutes });
}

export default function SleepTimer() {
  const life = player((state) => state.layers.fire?.params.life);
  const minutes = player((state) => state.prefs.sleepMin);
  const playing = player((state) => state.playing);
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState("");
  const [, tick] = useState(0);
  useEffect(() => {
    if (!playing || !minutes) return;
    const id = window.setInterval(() => tick((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, [playing, minutes]);
  if (!life) return null;
  const seconds = Math.ceil(playing ? remaining() : minutes * 60);
  return (
    <Section label="Sleep timer">
      <ChipGroup
        label="Fire sleep timer"
        options={options}
        value={
          custom || !presets.includes(minutes) ? "custom" : String(minutes)
        }
        onChange={(value) => {
          if (value === "custom") {
            setCustom(true);
            setDraft(String(minutes || life.sleepMin));
          } else {
            setCustom(false);
            applyTimer(Number(value));
          }
        }}
      />
      {custom && (
        <form
          className={s.custom}
          onSubmit={(e) => {
            e.preventDefault();
            applyTimer(Number(draft));
            setCustom(false);
          }}
        >
          <label>
            Minutes
            <input
              type="number"
              min={10}
              max={480}
              step={5}
              required
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <button type="submit">Set timer</button>
        </form>
      )}
      {minutes > 0 && (
        <p className={s.caption}>
          {life.mode === "sleep"
            ? `Burns down to embers over ${life.sleepMin} min. `
            : ""}
          Mix fades after {minutes} min.
          {playing && Number.isFinite(seconds)
            ? ` ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} remaining.`
            : ""}
        </p>
      )}
    </Section>
  );
}
