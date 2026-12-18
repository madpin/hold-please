// Fireplace overview controls.

import { FireParam } from "./controls";
import { FireActions } from "./FireActions";
import { FuelChips } from "./FuelChips";
import { HousingChips } from "./HousingChips";
import { RoomChips } from "./RoomChips";
import s from "./Tabs.module.css";
import { useTabControls } from "./useTabControls";

export default function FireTab() {
  const { fire, paths, visible } = useTabControls("Fire");
  if (!fire) return null;
  const faders = paths.filter(
    (path) => path !== "fire.intensity" && path !== "fire.housing",
  );
  return (
    <div className={s.tab}>
      <HousingChips />
      <FuelChips />
      <div id="fire-inline-intensity" className={s.inlineIntensity} />
      <div className={s.faders}>
        {faders.map((path) => (
          <FireParam key={path} path={path} />
        ))}
        {visible("burn.crackle") && <FireParam path="burn.crackle" />}
        {visible("fuel.moisture") && <FireParam path="fuel.moisture" />}
      </div>
      <RoomChips />
      <FireActions />
    </div>
  );
}
