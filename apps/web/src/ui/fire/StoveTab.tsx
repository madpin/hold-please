// Cast-iron stove controls: door, air and metal.
import { FireParam, Section } from "./controls";
import s from "./Tabs.module.css";
import { useTabControls } from "./useTabControls";

export default function StoveTab() {
  const { fire, paths } = useTabControls("Stove");
  if (!fire || !paths.length) return null;
  return (
    <Section label="Cast iron & air">
      <div className={s.faders}>
        {paths.map((path) => (
          <FireParam key={path} path={path} />
        ))}
      </div>
    </Section>
  );
}
