// Illustrated fireplace housing choices.
import { FIRE_PARAMS, type FireParams } from "@hold-please/scene";
import { player, setParam } from "../../state/store";
import { ChipGroup, Section } from "./controls";
import { housingStill } from "./housingStills";

const labels: Record<FireParams["fire"]["housing"], string> = {
  hearth: "Hearth",
  stove: "Stove",
  wall: "Wall unit",
  pit: "Fire pit",
  chiminea: "Chiminea",
  camp: "Campfire",
  candle: "Candle",
  torch: "Torch",
  forge: "Forge",
  sauna: "Sauna",
};
const options = FIRE_PARAMS.fire.housing.values.map((value) => ({
  value,
  label: labels[value],
  still: housingStill(value),
}));

export function HousingChips() {
  const current = player((s) => s.layers.fire?.params.fire.housing);
  if (!current) return null;
  return (
    <Section label="Housing">
      <ChipGroup
        label="Housing"
        options={options}
        value={current}
        onChange={(value) => setParam("fire.housing", value)}
      />
    </Section>
  );
}
