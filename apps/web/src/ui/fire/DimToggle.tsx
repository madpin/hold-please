// Dim mode switch for the fire picture and panel.
import { player, prefer } from "../../state/store";
import { Switch } from "./controls";

export default function DimToggle() {
  const dim = player((state) => Boolean(state.prefs.dim));
  return (
    <Switch label="Dim" checked={dim} onChange={(dim) => prefer({ dim })} />
  );
}
