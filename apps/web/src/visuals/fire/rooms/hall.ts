import { passes as flamePasses } from "../flame";
import { passes as logPasses } from "../logs";
import type { CreatePass, Room } from "../types";
import { compositionPass } from "../types/candle.helpers";

function hearthShader(
  ordinary: CreatePass | undefined,
  name: "log" | "flame",
  variant: (sources: Readonly<Record<string, string>>) => string,
): CreatePass {
  return (gl, sources) => {
    if (!ordinary) throw new Error(`Missing fire ${name} pass`);
    let active: ReturnType<CreatePass> | undefined;
    return {
      draw(frame) {
        active ??= ordinary(
          gl,
          frame.housing.surround === "hearth"
            ? { ...sources, [name]: variant(sources) }
            : sources,
        );
        active.draw(frame);
      },
      destroy() {
        active?.destroy();
      },
    };
  };
}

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
  factories: {
    log: hearthShader(
      logPasses.log,
      "log",
      (sources) => `${sources["candle-common"]}\n${sources["hall-log-f23b"]}`,
    ),
    flame: hearthShader(
      flamePasses.flame,
      "flame",
      (sources) => sources["hall-flame-f23b"],
    ),
  },
} satisfies Room;
