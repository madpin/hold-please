import type { Housing } from "../types";
import { outdoorFactories, outdoorPasses } from "./camp.helpers";

export default {
  camera: [0.65, 0.5, 3],
  light: [0.65, 0.2, 0.1],
  flame: "wood",
  bed: "logs",
  surround: "chiminea",
  passes: outdoorPasses,
  factories: outdoorFactories,
} satisfies Housing;
