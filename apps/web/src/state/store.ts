// Player scene, transport, panel and preference state.
import { create } from "zustand";
import { staleTransition } from "./crossfade";
import { type Prefs, restorePrefs, restoreScene, save } from "./persist";
export const player = create(() => ({
  ...restoreScene(),
  prefs: restorePrefs(matchMedia("(prefers-reduced-motion: reduce)").matches),
  transitionScene: null as ReturnType<typeof restoreScene>["scene"] | null,
  playing: false,
  background: "local" as "local" | "connecting" | "stream",
  streamNotice: "",
  begun: false,
  notice: "",
  tab: "Rain",
}));
export function prefer(patch: Partial<Prefs>) {
  player.setState((s) => ({ prefs: { ...s.prefs, ...patch } }));
}
player.subscribe((s, old) => {
  if (staleTransition(s, old)) player.setState({ transitionScene: null });
  if (s.scene !== old.scene || (s.begun && !old.begun))
    save("scene", { scene: s.scene, preset: s.preset });
  if (s.prefs !== old.prefs) save("prefs", s.prefs);
});
