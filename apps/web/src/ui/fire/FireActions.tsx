// Actions shared by the fire tabs.
import { AdvancedToggle } from "./AdvancedToggle";
import SurpriseMe from "./SurpriseMe";
import s from "./Tabs.module.css";

export function FireActions() {
  return (
    <div className={s.actions}>
      <SurpriseMe />
      <AdvancedToggle />
    </div>
  );
}
