import type { Housing } from "../types";
import { outdoorFactories, outdoorPasses } from "./camp.helpers";

export default {
  camera: [0.64, 0.5, 3],
  light: [0.64, 0.26, 0.1],
  flame: "wood",
  bed: "logs",
  surround: "camp",
  passes: outdoorPasses,
  factories: outdoorFactories,
} satisfies Housing;
