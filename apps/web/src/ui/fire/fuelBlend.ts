// One-hot fuel presets and blend recognition.
import type { FireParams } from "@hold-please/scene";

export const FUELS = ["wood", "coal", "gas", "electric"] as const;
type Fuel = (typeof FUELS)[number];
type Axes = Pick<FireParams["fuel"], "gas" | "coal" | "electric">;

export function fuelPreset(id: Fuel): Axes {
  return {
    gas: Number(id === "gas"),
    coal: Number(id === "coal"),
    electric: Number(id === "electric"),
  };
}

export function selectedFuel({ gas, coal, electric }: Axes): Fuel | null {
  return (
    FUELS.find((id) => {
      const axes = fuelPreset(id);
      return (
        axes.gas === gas && axes.coal === coal && axes.electric === electric
      );
    }) ?? null
  );
}
