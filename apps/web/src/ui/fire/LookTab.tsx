// Picture quality, flame and ember look, and room light.
import { player, prefer } from "../../state/store";
import { ChipGroup, FireParam, Section } from "./controls";
import DimToggle from "./DimToggle";
import s from "./Tabs.module.css";
import { useTabControls } from "./useTabControls";

const visualOptions = [
  { value: "off", label: "Off" },
  { value: "calm", label: "Calm" },
  { value: "full", label: "Full" },
];

export default function LookTab() {
  const { fire, paths, advanced, visible } = useTabControls("Look");
  const visuals = player((state) => state.prefs.visuals);
  if (!fire) return null;
  // The LED colour stays a Simple control for electric fires.
  const flame =
    !advanced && visible("look.tint") && !paths.includes("look.tint")
      ? [...paths, "look.tint"]
      : paths;
  return (
    <div className={s.tab}>
      <Section label="Picture">
        <ChipGroup
          label="Visuals"
          options={visualOptions}
          value={visuals}
          onChange={(value) => prefer({ visuals: value as typeof visuals })}
        />
        <DimToggle />
        {!advanced && (
          <p className={s.note}>
            Calm softens the motion. Sound plays at every setting.
          </p>
        )}
      </Section>
      {flame.length > 0 && (
        <Section label="Flame & embers">
          <div className={s.faders}>
            {flame.map((path) => (
              <FireParam key={path} path={path} />
            ))}
          </div>
        </Section>
      )}
      {advanced && (
        <Section label="Room light">
          <FireParam path="visual.timeOfDay" />
        </Section>
      )}
    </div>
  );
}
