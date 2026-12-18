import type { Housing } from "../types";
import { outdoorFactories, outdoorPasses } from "./camp.helpers";

export default {
  camera: [0.36, 0.5, 3],
  light: [0.36, 0.28, 0.1],
  flame: "wood",
  bed: "logs",
  surround: "pit",
  passes: outdoorPasses,
  factories: outdoorFactories,
} satisfies Housing;
