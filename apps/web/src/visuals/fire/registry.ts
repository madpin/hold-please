// Housing and room maps, and the rain/fire/both stage selection.
import type { FireParams } from "@hold-please/scene";
import cabin from "./rooms/cabin";
import hall from "./rooms/hall";
import living from "./rooms/living";
import outdoors from "./rooms/outdoors";
import camp from "./types/camp";
import candle from "./types/candle";
import chiminea from "./types/chiminea";
import coal from "./types/coal";
import electric from "./types/electric";
import forge from "./types/forge";
import gas from "./types/gas";
import hearth from "./types/hearth";
import pit from "./types/pit";
import sauna from "./types/sauna";
import stove from "./types/stove";
import torch from "./types/torch";
export const rooms = { living, cabin, hall, outdoors };
const housings = {
  hearth,
  stove,
  gas,
  coal,
  electric,
  camp,
  pit,
  chiminea,
  candle,
  torch,
  forge,
  sauna,
};
export function housingFor({ fire, fuel }: FireParams) {
  if (fire.housing === "hearth" && fuel.coal > 0.5) return housings.coal;
  if (fire.housing !== "wall") return housings[fire.housing];
  if (fuel.electric > fuel.gas && fuel.electric >= fuel.coal)
    return housings.electric;
  return fuel.coal > fuel.gas ? housings.coal : housings.gas;
}
export function stageSelection<
  R extends { params: unknown },
  F extends { fire: unknown; rain?: unknown },
>(props: R | F) {
  if ("fire" in props)
    return { kind: props.rain === undefined ? "fire" : "both", props } as const;
  return { kind: "rain", props } as const;
}
