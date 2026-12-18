import { createCabin } from "../rooms/cabin";
import type { Housing } from "../types";

import { cabinFinish } from "./f22-finish";

export default {
  camera: [0.39, 0.39, 2.5],
  light: [0.39, 0.39, 0.1],
  flame: "coal",
  bed: "coal",
  surround: "coal",
  passes: ["room", "fire-composite"],
  factories: { room: createCabin("coal"), "fire-composite": cabinFinish },
} satisfies Housing;
