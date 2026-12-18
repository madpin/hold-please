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
    },
    sample(time: number): readonly TimedFireEvent[] {
      if (!collapses.length) return empty;
      collapses = collapses.filter((e) => time - e.at < 3.3);
      return collapses.filter((e) => e.at <= time);
    },
  };
}
