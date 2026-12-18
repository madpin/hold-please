// chiminea housing: composition, camera, light and pass list.
import type { Housing } from "../types";
export default {
  camera: [0.33, 0.5, 2.5],
  light: [0.33, 0.35, 0.1],
  flame: "wood",
  bed: "logs",
  surround: "chiminea",
  passes: [
    "room",
    "log",
    "flame",
    "smoke",
    "particles",
    "haze",
    "fire-composite",
  ],
} satisfies Housing;
