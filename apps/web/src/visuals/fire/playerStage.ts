// Chooses the fire props of the player's stage from the mix layers and preferences.
import type { FireParams, FireTimelineChunk } from "@hold-please/scene";
import type { Layers } from "../../state/layers";
import type { Prefs } from "../../state/persist";
import type { VisualParams } from "../params";
import type { Quality } from "../quality";
import { describeFire } from "./describe";
import type { FireOptions } from "./types";

// Director curves that leave only a dull ember bed; the "embers" stage of the demo.
export const EMBER_CURVES: FireTimelineChunk["curves"] = Object.freeze({
  burn: [[0, 0]],
  heat: [[0, 0.81]],
  mass: [[0, 0.055]],
}) as FireTimelineChunk["curves"];

export type PlayerFireInput = {
  fireAvailable: boolean;
  layers: Layers;
  prefs: Pick<Prefs, "quality" | "visuals" | "dim">;
  seed: number;
  clock: () => number;
  // The rain window's visual params, drawn when the mix also has an audible rain layer.
  rain: Partial<VisualParams>;
};

export type PlayerFire = {
  fire: FireOptions;
  // Absent: fire alone. Null: rain layer present but muted (no overlay).
  rain: Partial<VisualParams> | null | undefined;
  label: string;
};

export function playerQuality({
  quality,
  visuals,
}: Pick<Prefs, "quality" | "visuals">): Quality {
  return visuals === "off"
    ? 0
    : ({ Auto: "auto", High: 2, Medium: 1, Low: 0 } as const)[quality];
}

// Whether a layer is silenced by its own mute or by another layer's solo.
export function layerSilenced(layers: Layers, type: keyof Layers) {
  const layer = layers[type];
  if (!layer) return true;
  if (layer.mute) return true;
  return (["rain", "fire"] as const).some(
    (other) => other !== type && layers[other]?.solo && !layer.solo,
  );
}

// Null leaves the rain stage and its props exactly as they are.
export function playerFire(input: PlayerFireInput): PlayerFire | null {
  const layer = input.layers.fire;
  if (!input.fireAvailable || !layer) return null;
  const params: FireParams = layer.params;
  const muted = layerSilenced(input.layers, "fire");
  const rainLayer = input.layers.rain
    ? !layerSilenced(input.layers, "rain")
    : undefined;
  const rain =
    rainLayer === undefined ? undefined : rainLayer ? input.rain : null;
  return {
    fire: {
      params,
      curves: muted ? EMBER_CURVES : undefined,
      seed: input.seed,
      clock: input.clock,
      quality: playerQuality(input.prefs),
      reducedMotion: input.prefs.visuals === "calm" || undefined,
      dim: input.prefs.dim ? 1 : 0,
    },
    rain,
    label: describeFire(params, { muted, rain: Boolean(rain) }),
  };
}
