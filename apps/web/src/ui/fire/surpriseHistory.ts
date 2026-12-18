// The previous five generated-fire states.
import type { MixState } from "../../state/layers";

type Snapshot = Pick<MixState, "scene" | "layers" | "preset">;
export type SurpriseHistory = { surpriseHistory: Snapshot[] };

export function rememberSurprise(state: Snapshot & Partial<SurpriseHistory>) {
  const { scene, layers, preset } = state;
  return [
    ...(state.surpriseHistory ?? []).slice(-4),
    { scene, layers, preset },
  ];
}

export function undoSurprisePatch(state: MixState & SurpriseHistory) {
  const previous = state.surpriseHistory.at(-1);
  if (!state.capabilities.fire || !previous) return null;
  return {
    ...previous,
    surpriseHistory: state.surpriseHistory.slice(0, -1),
    notice: `Surprise undone. Restored ${previous.scene.name}.`,
  };
}
