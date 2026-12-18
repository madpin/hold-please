import { createCabin } from "../rooms/cabin";
import type { Housing } from "../types";

import { cabinFinish } from "./f22-finish";

export default {
  camera: [0.39, 0.39, 2.0],
  light: [0.39, 0.39, 0.1],
  flame: "wood",
  bed: "logs",
  surround: "stove",
  passes: ["room", "fire-composite"],
  factories: { room: createCabin("stove"), "fire-composite": cabinFinish },
} satisfies Housing;
