import type { Room } from "../types";
import { outdoorFactories } from "../types/camp.helpers";

export default {
  layers: ["sky", "tree line", "clearing", "fire plane", "foreground"],
  reflectance: [0.25, 0.16, 0.105],
  create: outdoorFactories.room,
} satisfies Room;
