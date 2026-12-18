import type { Housing } from "../types";
import { compositionPass } from "./camp.helpers";

export default {
  camera: [0.59, 0.5, 2.5],
  light: [0.59, 0.38, 0.1],
  flame: "electric",
  bed: "pebbles",
  surround: "electric",
  passes: ["room", "fire-composite"],
  factories: { room: compositionPass("electric", "room") },
} satisfies Housing;
