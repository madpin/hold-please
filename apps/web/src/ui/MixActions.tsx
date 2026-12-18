// Library and sharing controls in the player panel.
import { MixesSheet } from "./MixesSheet";
import { ShareSheet } from "./ShareSheet";
import s from "./Sheet.module.css";

export function MixActions() {
  return (
    <div className={s.playerActions}>
      <MixesSheet />
      <ShareSheet />
    </div>
  );
}
