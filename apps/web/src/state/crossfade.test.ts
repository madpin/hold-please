import { expect, test } from "bun:test";
import {
  crossfadeSeconds,
  FAST_FADE,
  SLOW_FADE,
  staleTransition,
} from "./crossfade";

type Scene = { name: string };
type State = { preset: string; scene: Scene; transitionScene: Scene | null };

// Mirrors the store: every update runs the stale-transition check.
function store(initial: State) {
  let state = initial;
  return {
    set(patch: Partial<State>) {
      const old = state;
      state = { ...state, ...patch };
      if (staleTransition(state, old))
        state = { ...state, transitionScene: null };
      return crossfadeSeconds(state);
    },
  };
}

test("presets fade slowly, edits and saved mixes fade fast", () => {
  const mix = { name: "Saved" };
  const s = store({ preset: "", scene: { name: "A" }, transitionScene: null });
  expect(s.set({ preset: "forest", scene: { name: "Forest" } })).toBe(
    SLOW_FADE,
  );
  expect(s.set({ preset: "", scene: { name: "Edited" } })).toBe(FAST_FADE);
  expect(s.set({ preset: "", scene: mix })).toBe(FAST_FADE);
});

test("the slow fade covers the prompt transition and its undo only", () => {
  const mix = { name: "Saved" };
  const generated = { name: "Generated" };
  const s = store({ preset: "", scene: mix, transitionScene: null });
  expect(s.set({ scene: generated, transitionScene: generated })).toBe(
    SLOW_FADE,
  );
  expect(s.set({ scene: mix, transitionScene: mix })).toBe(SLOW_FADE);
  expect(s.set({ scene: { name: "Edited" } })).toBe(FAST_FADE);
  // Reloading the same saved mix object later must not reuse the slow fade.
  expect(s.set({ scene: mix })).toBe(FAST_FADE);
  expect(s.set({ scene: generated })).toBe(FAST_FADE);
});

test("unrelated updates keep a pending prompt transition", () => {
  const generated = { name: "Generated" };
  const state = { preset: "", scene: generated, transitionScene: generated };
  expect(staleTransition({ ...state }, state)).toBe(false);
  expect(crossfadeSeconds(state)).toBe(SLOW_FADE);
});
