// Layer audibility, render cost and the fire flag check for stream mixes.
import {
  type AnyScene,
  type FireLayer,
  type Mix,
  renderCost,
} from "@hold-please/scene";

// Silent mixes still pay for the MP3 encoder.
const MIN_UNITS = 0.1;

function audible(mix: Mix, type: "rain" | "fire") {
  const solo = mix.layers.some((layer) => layer.solo);
  const layer = mix.layers.find((l) => l.type === type);
  return layer && !layer.mute && (!solo || layer.solo) ? layer : undefined;
}

export function audibleFire(mix: Mix): FireLayer | undefined {
  return audible(mix, "fire") as FireLayer | undefined;
}

export function hasFireLayer(scene: AnyScene): boolean {
  return scene.v === 2 && scene.layers.some((layer) => layer.type === "fire");
}

// A v1 scene is one rain layer, one unit.
export function sceneCost(scene: AnyScene): number {
  return scene.v === 1 ? 1 : Math.max(MIN_UNITS, renderCost(scene));
}
