// Fuel presets for the overview and fuel tab.
import { player } from "../../state/store";
import { ChipGroup, Section } from "./controls";
import { FUELS, fuelPreset, selectedFuel } from "./fuelBlend";
import s from "./Tabs.module.css";

const options = FUELS.map((value) => ({
  value,
  label: value[0].toUpperCase() + value.slice(1),
}));

export function FuelChips() {
  const fuel = player((state) => state.layers.fire?.params.fuel);
  if (!fuel) return null;
  const current = selectedFuel(fuel);
  function select(value: string) {
    const id = FUELS.find((item) => value === item);
    if (!id) return;
    player.setState((state) => {
      const fire = state.layers.fire;
      if (!fire) return state;
      const params = {
        ...fire.params,
        fuel: { ...fire.params.fuel, ...fuelPreset(id) },
      };
      return {
        layers: { ...state.layers, fire: { ...fire, params } },
        preset: "",
      };
    });
  }
  return (
    <div className={s.fuel}>
      <Section label="Fuel">
        <ChipGroup
          label="Fuel"
          description={current ? undefined : "Blended"}
          value={current ?? ""}
          options={options}
          onChange={select}
        />
      </Section>
      {!current && <span className={s.blended}>Blended</span>}
    </div>
  );
}
