// Fuel selection, wood character and blend proportions.
import { FIRE_PARAMS } from "@hold-please/scene";
import { setParam } from "../../state/store";
import { ChipGroup, FireParam, Section } from "./controls";
import { FireActions } from "./FireActions";
import { FuelChips } from "./FuelChips";
import s from "./Tabs.module.css";
import { useTabControls } from "./useTabControls";

const blends = ["fuel.gas", "fuel.coal", "fuel.electric"];
const species = FIRE_PARAMS.fuel.species.values.map((value) => ({
  value,
  label: value[0].toUpperCase() + value.slice(1),
}));
export default function FuelTab() {
  const { fire, paths, advanced, visible } = useTabControls("Fuel");
  if (!fire) return null;
  const wood = paths.filter(
    (path) => path !== "fuel.species" && !blends.includes(path),
  );
  return (
    <div className={s.tab}>
      <FuelChips />
      {advanced && (
        <Section label="Blend">
          <div className={s.faders}>
            {paths
              .filter((path) => blends.includes(path))
              .map((path) => (
                <FireParam key={path} path={path} />
              ))}
            <FireParam path="fuel.wood" readOnly badge="AUTO" />
          </div>
        </Section>
      )}
      {paths.includes("fuel.species") && (
        <Section label="Wood species">
          <ChipGroup
            label="Wood species"
            options={species}
            value={fire.fuel.species}
            onChange={(value) => setParam("fuel.species", value)}
            size="sm"
          />
        </Section>
      )}
      {wood.length > 0 && (
        <div className={s.faders}>
          {wood.map((path) => (
            <FireParam key={path} path={path} />
          ))}
          {advanced && visible("burn.pop") && <FireParam path="burn.pop" />}
        </div>
      )}
      <FireActions />
    </div>
  );
}
