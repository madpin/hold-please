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
  let collapses: TimedFireEvent[] = [];
  return {
    event(event: FireVisualEvent, at: number) {
      if (
        event.kind === "collapse" &&
        !collapses.some((e) => e.frame === event.frame)
      )
        collapses.push({ ...event, at });
      // Nothing is dropped by age: a capture clock may seek back to an earlier collapse.
      if (collapses.length > 16) collapses = collapses.slice(-16);
    },
    sample(time: number): readonly TimedFireEvent[] {
      if (!collapses.length) return empty;
      return collapses.filter((e) => e.at <= time && time - e.at < 3.3);
    },
  };
}
