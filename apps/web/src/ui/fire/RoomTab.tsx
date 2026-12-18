// Room acoustics and shared exterior sound.
import { PARAMS } from "@hold-please/scene";
import { FireParam, Section } from "./controls";
import { FireActions } from "./FireActions";
import { RoomChips } from "./RoomChips";
import s from "./Tabs.module.css";
import { useTabControls } from "./useTabControls";

export default function RoomTab() {
  const { fire, paths, advanced, rainLayerPresent } = useTabControls("Room");
  if (!fire) return null;
  return (
    <div className={s.tab}>
      <RoomChips />
      {advanced && (
        <>
          <div className={s.faders}>
            {paths
              .filter((path) => path !== "room.kind")
              .map((path) => (
                <FireParam key={path} path={path} />
              ))}
          </div>
          <Section label="Outside">
            <div className={s.faders}>
              <FireParam path="wind.speed" label="Outside wind" />
              {rainLayerPresent && (
                <FireParam path="rain.intensity" label="Outside rain" />
              )}
            </div>
          </Section>
          <Section label="Environment">
            <div className={s.environment}>
              {Object.keys(PARAMS.env).map((key) => (
                <FireParam key={key} path={`env.${key}`} />
              ))}
            </div>
          </Section>
        </>
      )}
      <FireActions />
    </div>
  );
}
