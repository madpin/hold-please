import { createCabin } from "../rooms/cabin";
import type { Housing } from "../types";

export default {
  camera: [0.39, 0.39, 2.5],
  light: [0.39, 0.39, 0.1],
  flame: "wood",
  bed: "logs",
  surround: "stove",
  passes: ["room", "fire-composite"],
  factories: { room: createCabin("stove") },
} satisfies Housing;
