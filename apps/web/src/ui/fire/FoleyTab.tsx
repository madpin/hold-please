// Foley toggles (poker, kettle, clock, cat, night) and their levels.
import { FOLEY_TOGGLE_LEVEL } from "@hold-please/scene";
import { setParam } from "../../state/store";
import { ChipGroup, FireParam, Section } from "./controls";
import s from "./Tabs.module.css";
import { useTabControls } from "./useTabControls";

type Key = keyof typeof FOLEY_TOGGLE_LEVEL;
const labels: Record<Key, string> = {
  poker: "Poker",
  kettle: "Kettle",
  clock: "Clock",
  purr: "Cat purring",
  night: "Night",
};

export default function FoleyTab() {
  const { fire, advanced, paths } = useTabControls("Foley");
  if (!fire) return null;
  const keys = paths.map((path) => path.slice("foley.".length) as Key);
  const on = keys.filter((key) => fire.foley[key] > 0);
  return (
    <Section label="Foley">
      <ChipGroup
        multiple
        label="Foley sounds"
        options={keys.map((key) => ({
          value: key,
          label: labels[key] ?? key,
        }))}
        value={on}
        onChange={(next) => {
          for (const key of keys) {
            const wanted = next.includes(key);
            if (wanted !== on.includes(key))
              setParam(`foley.${key}`, wanted ? FOLEY_TOGGLE_LEVEL[key] : 0);
          }
        }}
      />
      {advanced && on.length > 0 && (
        <div className={s.faders}>
          {on.map((key) => (
            <FireParam key={key} path={`foley.${key}`} />
          ))}
        </div>
      )}
    </Section>
  );
}
