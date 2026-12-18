// Seeded fire draw, seed caption and undo toast.
import { useEffect, useState } from "react";
import { loadScene } from "../../audio/EngineHost";
import { fireAvailable, player } from "../../state/store";
import { surprise } from "../ScenePicker";
import s from "./SurpriseMe.module.css";
import { undoSurprisePatch } from "./surpriseHistory";

function undo() {
  const patch = undoSurprisePatch(player.getState());
  if (!patch) return;
  player.setState(patch);
  loadScene();
}

export function SurpriseToast() {
  const history = player((s) => s.surpriseHistory);
  const seed = player((s) => s.scene.seed);
  const [expired, setExpired] = useState<typeof history>();
  useEffect(() => {
    if (!history.length) return;
    const id = window.setTimeout(() => setExpired(history), 8000);
    return () => window.clearTimeout(id);
  }, [history]);
  if (!history.length || history === expired) return null;
  return (
    <div className={s.toast}>
      <span>Surprise {seed}</span>
      <button type="button" onClick={undo}>
        Undo
      </button>
    </div>
  );
}

export default function SurpriseMe() {
  const available = player(fireAvailable);
  const seed = player((s) => (s.surpriseHistory.length ? s.scene.seed : null));
  if (!available) return null;
  async function copy() {
    try {
      await navigator.clipboard.writeText(String(seed));
      player.setState({ notice: `Copied seed ${seed}` });
    } catch {
      player.setState({ notice: `Copy unavailable. Seed ${seed}` });
    }
  }
  return (
    <div className={s.draw}>
      <button type="button" className={s.button} onClick={surprise}>
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
        >
          <rect x="2" y="2" width="16" height="16" rx="4" strokeWidth="1.5" />
          {[6, 14].flatMap((x) =>
            [6, 14].map((y) => (
              <circle
                key={x * 20 + y}
                cx={x}
                cy={y}
                r="1"
                fill="currentColor"
              />
            )),
          )}
          <circle cx="10" cy="10" r="1" fill="currentColor" />
        </svg>
        Surprise me
      </button>
      {seed !== null && (
        <div className={s.caption}>
          <span>Seed {seed}</span>
          <button aria-label="Copy seed" type="button" onClick={copy}>
            Copy
          </button>
          <button aria-label="Undo last draw" type="button" onClick={undo}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
