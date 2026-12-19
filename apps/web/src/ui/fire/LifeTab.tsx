// Lifecycle: mode, burn scrubber, sleep timer, burn settings and foley.
import { FireParam, Section } from "./controls";
import DimToggle from "./DimToggle";
import FoleyTab from "./FoleyTab";
import s from "./Life.module.css";
import LifeScrubber from "./LifeScrubber";
import SleepTimer from "./SleepTimer";
import tabs from "./Tabs.module.css";
import { useTabControls } from "./useTabControls";

export default function LifeTab() {
  const { fire, paths } = useTabControls("Life");
  if (!fire) return null;
  const extra = paths.filter((path) => path !== "life.mode");
  return (
    <div className={s.life}>
      {paths.includes("life.mode") && <FireParam path="life.mode" />}
      <LifeScrubber params={fire} />
      <SleepTimer />
      <DimToggle />
      {extra.length > 0 && (
        <Section label="Burn settings">
          <div className={tabs.faders}>
            {extra.map((path) => (
              <FireParam key={path} path={path} />
            ))}
          </div>
        </Section>
      )}
      <FoleyTab />
    </div>
  );
}
