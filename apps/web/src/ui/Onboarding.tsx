// First-gesture entry to the rain player.
import { play } from "../audio/EngineHost";
import { useSharedScene } from "../net/useSharedScene";
import {
  addMix,
  listAllMixes,
  listMixes,
  saveAllMixes,
  saveMixes,
} from "../state/mixes";
import { fireAvailable, loadMix, player } from "../state/store";
import { Icon } from "./Icon";
import o from "./Onboarding.module.css";
import s from "./Player.module.css";
import { sharedPromise } from "./scenes";
export function Onboarding({ begun }: { begun: boolean }) {
  const route = useSharedScene();
  const fireOn = player(fireAvailable);
  async function begin() {
    if (route.kind !== "ready") {
      await play();
      return;
    }
    const { id, scene } = route.mix;
    if (scene.v === 2 || fireOn) {
      loadMix(scene);
      await play();
      if (player.getState().begun) {
        if (scene.v === 1) saveMixes(addMix(listMixes(), id, scene));
        else saveAllMixes(addMix(listAllMixes(), id, scene));
        const { notice } = player.getState();
        if (!notice.startsWith("Audio could"))
          player.setState({
            notice: [notice, `Scene loaded: ${scene.name}`]
              .filter(Boolean)
              .join(" "),
          });
      }
      return;
    }
    player.setState({ scene, preset: "" });
    await play();
    if (player.getState().begun) {
      saveMixes(addMix(listMixes(), id, scene));
      player.setState({ notice: `Scene loaded: ${scene.name}` });
    }
  }

  return (
    <section inert={begun} aria-hidden={begun} className={s.welcome}>
      <p className={s.eyebrow}>
        <Icon name="rain" />
        {route.kind === "ready" ? "hold-please" : "Rain, generated live"}
      </p>
      <h1>{route.kind === "ready" ? route.mix.scene.name : "hold-please"}</h1>
      <p aria-live="polite" className={s.promise}>
        {route.kind === "loading"
          ? "Opening shared scene…"
          : route.kind === "failed"
            ? route.message
            : route.kind === "ready"
              ? sharedPromise(route.mix.scene, fireOn)
              : "Endless, living rain to focus, rest or fall asleep to."}
        {fireOn && route.kind !== "loading" && (
          <span className={o.layers}>
            Rain and fire are layers: mix them, mute one with R or F.
          </span>
        )}
      </p>
      {route.kind !== "loading" && (
        <button type="button" className={s.begin} onClick={begin}>
          <Icon name="play" />
          {route.kind === "ready" ? "Tap to play" : "Play rain"}
        </button>
      )}
      <small className={s.footnote}>Best with headphones</small>
    </section>
  );
}
