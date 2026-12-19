// Plain-language description of the decorative fire picture for assistive technology.
import type { FireParams } from "@hold-please/scene";

type Fuel = "wood" | "coal" | "gas" | "electric";

// Mirrors the fuel choice of `housingFor`, so the words match the drawn housing.
function fuelOf({ fire, fuel }: Pick<FireParams, "fire" | "fuel">): Fuel {
  if (fire.housing === "wall") {
    if (fuel.electric > fuel.gas && fuel.electric >= fuel.coal)
      return "electric";
    return fuel.coal > fuel.gas ? "coal" : "gas";
  }
  const strongest = Math.max(fuel.gas, fuel.coal, fuel.electric);
  if (strongest < 0.5) return "wood";
  if (fuel.electric === strongest) return "electric";
  return fuel.coal === strongest ? "coal" : "gas";
}

const places: Record<FireParams["fire"]["housing"], string> = {
  hearth: " in a stone hearth",
  stove: " in a cast-iron stove",
  wall: " in a wall-mounted fireplace",
  pit: " in a fire pit",
  chiminea: " in a clay chiminea",
  camp: " at a campsite",
  candle: "",
  torch: "",
  forge: " in a blacksmith’s forge",
  sauna: " in a sauna stove",
};

function subject(params: FireParams) {
  const { housing } = params.fire;
  if (housing === "candle") return "a single candle flame";
  if (housing === "torch") return "a burning torch";
  const fuel = fuelOf(params);
  const kind = fuel === "electric" ? "an electric fire" : `a ${fuel} fire`;
  return `${kind}${places[housing]}`;
}

function state(intensity: number) {
  if (intensity < 0.12) return "glowing embers";
  if (intensity < 0.35) return "burning low";
  if (intensity < 0.7) return "burning steadily";
  return "burning fiercely";
}

export type FireDescription = {
  // Fire layer muted: the picture shows only an ember glow.
  muted?: boolean;
  // Rain is drawn on a window beside the fire.
  rain?: boolean;
};

export function describeFire(
  params: FireParams,
  { muted = false, rain = false }: FireDescription = {},
) {
  const parts = [
    subject(params),
    muted ? "banked to an ember glow" : state(params.fire.intensity),
  ];
  const fuel = fuelOf(params);
  if (
    !muted &&
    params.look.sparks >= 0.35 &&
    params.fire.intensity >= 0.35 &&
    (fuel === "wood" || fuel === "coal") &&
    params.fire.housing !== "candle"
  )
    parts.push("with sparks");
  if (rain) parts.push("rain streaking down a window beside it");
  return `Decorative picture: ${parts.join(", ")}`;
}
