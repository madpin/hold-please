// Layer types, parameter groups, and mixer order.
import { FIRE_GROUPS } from "./fire/params";

export const MAX_LAYERS = { rain: 1, fire: 1 } as const;

export const LAYER_TYPES = {
  rain: {
    groups: ["rain", "surfaces", "thunder"],
    maxLayers: MAX_LAYERS.rain,
    displayName: "Rain",
    order: 0,
  },
  fire: {
    groups: FIRE_GROUPS,
    maxLayers: MAX_LAYERS.fire,
    displayName: "Fire",
    order: 1,
  },
} as const;
