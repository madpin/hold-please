import type { Room } from "../types";
import { compositionPass } from "../types/candle.helpers";

export default {
  layers: [
    "vault",
    "recesses",
    "wall",
    "flagstones",
    "atmosphere",
    "foreground",
  ],
  reflectance: [0.2, 0.14, 0.1],
  create: compositionPass("hall"),
} satisfies Room;
