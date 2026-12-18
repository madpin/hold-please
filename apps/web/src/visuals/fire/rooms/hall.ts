import { passes } from "../logs";
import type { CreatePass, Room } from "../types";
import { compositionPass } from "../types/candle.helpers";

const createHallLogs: CreatePass = (gl, sources) => {
  const ordinary = passes.log;
  if (!ordinary) throw new Error("Missing fire log pass");
  let active: ReturnType<CreatePass> | undefined;
  return {
    draw(frame) {
      active ??= ordinary(
        gl,
        frame.housing.surround === "hearth"
          ? {
              ...sources,
              log: `${sources["candle-common"]}\n${sources["hall-log-f23b"]}`,
            }
          : sources,
      );
      active.draw(frame);
    },
    destroy() {
      active?.destroy();
    },
  };
};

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
  factories: { log: createHallLogs },
} satisfies Room;
