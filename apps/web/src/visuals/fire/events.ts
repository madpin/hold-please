// Engine events queued for the picture, sampled by render time.
export interface FireVisualEvent {
  kind:
    | "tick"
    | "pop"
    | "sizzle"
    | "thump"
    | "collapse"
    | "flare"
    | "gust"
    | "log"
    | "poker"
    | "ignite"
    | "relay";
  frame: number;
  x: number;
  amp: number;
}
export interface TimedFireEvent extends FireVisualEvent {
  at: number;
}
const empty: readonly TimedFireEvent[] = [];
export function createEvents() {
  return {
    event(_event: FireVisualEvent, _at: number) {},
    sample(_time: number): readonly TimedFireEvent[] {
      return empty;
    },
  };
}
