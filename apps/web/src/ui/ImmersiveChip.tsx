// Immersive playback and interface controls.
import { useEffect, useState } from "react";
import { toggle } from "../audio/EngineHost";
import { chipIdle, idleDelay, toggleChrome } from "../state/chrome";
import { player } from "../state/store";
import { Icon } from "./Icon";
import s from "./Player.module.css";

export function ImmersiveChip() {
  const playing = player((state) => state.playing);
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = 0;
    function wake() {
      const start = performance.now();
      setIdle(false);
      clearTimeout(timer);
      timer = window.setTimeout(
        () => setIdle(chipIdle(performance.now() - start)),
        idleDelay + 1,
      );
    }
    const events = ["pointermove", "pointerdown", "keydown", "focusin"];
    wake();
    for (const event of events) window.addEventListener(event, wake);
    return () => {
      clearTimeout(timer);
      for (const event of events) window.removeEventListener(event, wake);
    };
  }, []);
  return (
    <div className={s.chip} data-idle={idle}>
      <button
        type="button"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => void toggle()}
      >
        <Icon name={playing ? "pause" : "play"} />
      </button>
      <button type="button" onClick={toggleChrome}>
        Show
      </button>
    </div>
  );
}
