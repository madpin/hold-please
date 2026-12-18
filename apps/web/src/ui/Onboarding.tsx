// First-gesture entry to the rain player.
import { play } from "../audio/EngineHost";
import { useSharedScene } from "../net/useSharedScene";
import { addMix, listMixes, saveMixes } from "../state/mixes";
import { player } from "../state/store";
import { Icon } from "./Icon";
import s from "./Player.module.css";
export function Onboarding({ begun }: { begun: boolean }) {
  const route = useSharedScene();
  async function begin() {
    if (route.kind !== "ready") {
      await play();
      return;
    }
    const { id, scene } = route.mix;
    player.setState({ scene, preset: "" });
    await play();
    if (player.getState().begun) {
      saveMixes(addMix(listMixes(), id, scene));
      player.setState({ notice: `Scene loaded: ${scene.name}` });
    }
  }

  return (
    <section inert={begun} aria-hidden={begun} className={s.welcome}>
      <Icon name="rain" />
      <h1>{route.kind === "ready" ? route.mix.scene.name : "hold-please"}</h1>
      <p aria-live="polite">
        {route.kind === "loading"
          ? "Opening shared scene…"
          : route.kind === "failed"
            ? route.message
            : route.kind === "ready"
              ? "A rain scene shared with you."
              : "Procedural rain for quieter moments."}
      </p>
      {route.kind !== "loading" && (
        <button type="button" onClick={begin}>
          <Icon name="play" />
          {route.kind === "ready" ? "Tap to play" : "Play rain"}
        </button>
      )}
    </section>
  );
}
