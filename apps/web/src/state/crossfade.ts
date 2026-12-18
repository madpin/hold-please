// Visual crossfade length for a scene change.
export const SLOW_FADE = 1.5;
export const FAST_FADE = 0.12;

type FadeState<T> = { preset: string; scene: T; transitionScene: T | null };

export function crossfadeSeconds<T>(s: FadeState<T>) {
  const prompted = s.transitionScene !== null && s.scene === s.transitionScene;
  return s.preset || prompted ? SLOW_FADE : FAST_FADE;
}

// The prompt-driven transition target is one-shot: any other scene change ends it.
export function staleTransition<T>(s: FadeState<T>, old: FadeState<T>) {
  return (
    s.transitionScene !== null &&
    s.scene !== old.scene &&
    s.scene !== s.transitionScene
  );
}
