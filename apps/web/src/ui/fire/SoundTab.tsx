// Fire sound, chimney draught and flue wind.
import { FireParam, Section } from "./controls";
import s from "./Tabs.module.css";
import { useTabControls } from "./useTabControls";

export default function SoundTab() {
  const { fire, paths, advanced } = useTabControls("Sound");
  if (!fire) return null;
  const flue = paths.filter((path) => path.startsWith("flue."));
  const burn = paths.filter((path) => !flue.includes(path));
  return (
    <div className={s.tab}>
      <Section label="Fire sound">
        {burn.length > 0 ? (
          <div className={s.faders}>
            {burn.map((path) => (
              <FireParam key={path} path={path} />
            ))}
          </div>
        ) : (
          <p className={s.note}>
            Crackle is available with wood. Open Advanced for more sound
            controls.
          </p>
        )}
      </Section>
      {flue.length > 0 && (
        <Section label="Chimney">
          <div className={s.faders}>
            {flue.map((path) => (
              <FireParam key={path} path={path} />
            ))}
          </div>
        </Section>
      )}
      {advanced && (
        <Section label="Wind">
          <FireParam path="wind.speed" label="Wind speed" />
        </Section>
      )}
    </div>
  );
}
