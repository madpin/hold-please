// Applicable controls for the active fire tab.
import { useState } from "react";
import { fireAvailable, player } from "../../state/store";
import {
  type FireTab,
  fireTabControls,
  isParamVisible,
  woodFraction,
} from "../groups";
import { dampnessVisible } from "./gating";

export function useTabControls(tab: FireTab) {
  const fire = player((s) =>
    fireAvailable(s) ? s.layers.fire?.params : undefined,
  );
  const rainLayerPresent = player((s) => Boolean(s.layers.rain));
  const advanced = player((s) => s.prefs.advanced?.fire ?? false);
  const wood = fire ? woodFraction(fire.fuel) : 0;
  const [previous, remember] = useState(() => dampnessVisible(wood));
  const dampness = dampnessVisible(wood, previous);
  if (previous !== dampness) remember(dampness);
  const ctx = { rainLayerPresent };
  const paths = fire
    ? fireTabControls(tab, fire, ctx, { advanced }).map((c): string => c.path)
    : [];
  const visible = (path: string) =>
    Boolean(
      fire &&
        isParamVisible(path, fire, ctx) &&
        (path !== "fuel.moisture" || dampness),
    );
  return {
    fire,
    rainLayerPresent,
    advanced,
    paths: paths.filter(visible),
    visible,
  };
}
