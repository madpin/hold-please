// First-gesture entry to the rain player.
import { play } from "../audio/EngineHost";
import { Icon } from "./Icon";
import s from "./Player.module.css";
export function Onboarding() {
  return (
    <section className={s.welcome}>
      <Icon name="rain" />
      <h1>hold-please</h1>
      <p>Procedural rain for quieter moments.</p>
      <button type="button" onClick={play}>
        <Icon name="play" />
        Tap to begin
      </button>
    </section>
  );
}
