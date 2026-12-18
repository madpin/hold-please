// Fire timeline chunk and director event types.
export const FIRE_DIRECTOR_VERSION = 1;

export type FireCurve = [number, number][];

export type FireDirectorEvent =
  | { t: number; kind: "logAdded"; size: number }
  | { t: number; kind: "collapse"; strength: number }
  | { t: number; kind: "poker" }
  | { t: number; kind: "flare"; strength: number; dur: number }
  | { t: number; kind: "ignite" }
  | {
      t: number;
      kind: "kettle";
      bout: [heat: number, boil: number, whistle: number, cool: number];
    }
  | { t: number; kind: "purr"; dur: number }
  | { t: number; kind: "steam" };

export type FireTimelineChunk = {
  v: 1;
  kind: "fire";
  fv: number;
  sliceHash: string;
  seed: number;
  t0: number;
  t1: number;
  curves: {
    burn?: FireCurve;
    heat?: FireCurve;
    mass?: FireCurve;
    gust?: FireCurve;
    draft?: FireCurve;
  };
  events: FireDirectorEvent[];
};
