// Pure mapping from fire params and director curves to render uniforms.
import {
  type FireCurve,
  type FireParams,
  type FireTimelineChunk,
  fireDiameter,
  flickerHz,
  housingEnclosure,
  nearestPreset,
  woodFraction,
} from "@hold-please/scene";

import { hearthScale } from "./types/hearth";

function sample(points: FireCurve | undefined, t: number, fallback: number) {
  if (!points?.length) return fallback;
  let previous = points[0];
  for (const point of points) {
    if (t <= point[0]) {
      const dt = point[0] - previous[0];
      return dt
        ? previous[1] + ((point[1] - previous[1]) * (t - previous[0])) / dt
        : point[1];
    }
    previous = point;
  }
  return previous[1];
}

export function fireParams(
  p: FireParams,
  curves: FireTimelineChunk["curves"] = {},
  t = 0,
) {
  const { fire, fuel, room, look } = p;
  const burn = sample(curves.burn, t, fire.intensity);
  const heat = sample(curves.heat, t, burn);
  const brightness = (0.25 + 0.75 * burn) * (0.7 + 0.3 * look.glow);
  const clear = [
    brightness * (0.46 - 0.24 * fuel.gas),
    brightness * (0.18 - 0.06 * fuel.moisture),
    brightness * (0.09 + 0.35 * fuel.gas),
  ] as const;
  return {
    projection: fire.housing === "hearth" ? hearthScale(fire.distance) : 1,
    fire,
    fuel,
    room,
    look,
    clear,
    burn,
    heat,
    mass: sample(curves.mass, t, 1),
    gust: sample(curves.gust, t, 0),
    draft: sample(curves.draft, t, p.flue.draft),
    diameter: fireDiameter(fire.size),
    flickerHz: flickerHz(fire.size),
    wood: woodFraction(fuel),
    enclosure: housingEnclosure(fire.housing, p.stove.door).enclosure,
    preset: nearestPreset(p),
    flameScale: 0.4 + 1.2 * burn,
    logShift: 0,
    logRadius: fuel.logSize / 200,
    smoke: look.smoke * (1 + fuel.moisture) * woodFraction(fuel),
    sparks: look.sparks * (1 + fuel.resin) * woodFraction(fuel),
  };
}
