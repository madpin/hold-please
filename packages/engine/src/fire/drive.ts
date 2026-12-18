// Shared block inputs, component impulses, and mid/side accumulation buses.
import { newFireParams } from "./defaults";
import { BLOCK, BURN_REFERENCE } from "./trims";

export const DIRECTOR_KINDS = [
  "logAdded",
  "collapse",
  "poker",
  "flare",
  "ignite",
  "kettle",
  "purr",
  "steam",
] as const;
export type Quality = 0 | 1 | 2;
export type FireDrive = ReturnType<typeof createDrive>;
export function createDrive(
  rate: number,
  seed: number,
  quality: Quality,
  debug: boolean,
) {
  return {
    rate,
    seed,
    quality,
    debug,
    frame: 0,
    timeSec: 0,
    p: newFireParams(),
    d: {
      D: 0,
      woodFraction: 1,
      enclosure: 0,
      metal: 0,
      hollowHzLo: 0,
      hollowHzHi: 0,
      hasFlue: false,
      flickerHz: 0,
      distance: 0,
      distanceDb: 0,
      eventFloor: 0,
      lowpassHz: 0,
    },
    I: 0,
    // Neutral when no chunk covers timeSec: burn/heat 0.7, mass 1, gust/draft 0.5.
    curve: {
      burn: BURN_REFERENCE,
      heat: BURN_REFERENCE,
      mass: 1,
      gust: 0.5,
      draft: 0.5,
    },
    windSpeed: 0,
    windGust: 0.5,
    gust: new Float64Array(BLOCK).fill(1),
    // a=size/strength/purr duration, b=flare duration; kettle uses a,b,c,cool in bout order.
    events: {
      count: 0,
      kind: new Uint8Array(256),
      at: new Uint8Array(256),
      a: new Float64Array(256),
      b: new Float64Array(256),
      c: new Float64Array(256),
      cool: new Float64Array(256),
    },
    excite: { count: 0, at: new Uint8Array(256), amp: new Float64Array(256) },
    rain: { present: false, level: 0 },
  };
}
function pair() {
  return { mid: new Float64Array(BLOCK), side: new Float64Array(BLOCK) };
}
export function createBuses() {
  return {
    low: pair(),
    bed: pair(),
    air: pair(),
    events: pair(),
    foley: pair(),
  };
}
export type FireBuses = ReturnType<typeof createBuses>;
