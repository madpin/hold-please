// Placeholder fire tab body: lists the tab's visible controls until the real panel lands.
import { player } from "../../state/store";
import { type FireTab, fireTabControls } from "../groups";
import s from "../Player.module.css";

export function StubTab({ tab }: { tab: FireTab }) {
  const fire = player((state) => state.layers.fire);
  const rain = player((state) => state.layers.rain !== null);
  const advanced = player((state) => state.prefs.advanced?.fire ?? false);
  if (!fire) return null;
  const controls = fireTabControls(
    tab,
    fire.params,
    { rainLayerPresent: rain },
    { advanced },
  );
  return (
    <div className={s.fields}>
      <p>{tab} controls</p>
      <ul>
        {controls.map(({ path, param }) => (
          <li key={path}>{param.label}</li>
        ))}
      </ul>
    </div>
  );
}
