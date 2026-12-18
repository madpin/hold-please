// Per-layer disclosure for fire controls.
import { player, setAdvanced } from "../../state/store";
import s from "./Tabs.module.css";

export function AdvancedToggle() {
  const active = player((s) => s.prefs.advanced?.fire ?? false);
  return (
    <button
      type="button"
      className={s.toggle}
      aria-label="Advanced controls"
      aria-pressed={active}
      onClick={() => setAdvanced("fire", !active)}
    >
      <span className={s.indicator} aria-hidden="true" />
      Advanced
    </button>
  );
}
