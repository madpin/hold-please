// Forced lightning preview and its delay readout.

import { hash, resolveStrike } from "@hold-please/engine";
import type { LightningCandidate, Scene } from "@hold-please/scene";
import { quantity } from "../units";

const seed = 0x4a3462;
export const previewCandidate = {
  t: 0,
  type: "lightning",
  u: 0,
  z: 0,
  beta: 0.5,
  bearing: hash(seed, 0, 0) / 0x80000000 - 1,
  strokes: 2,
  seed,
} satisfies LightningCandidate;

export function previewDelayText(scene: Scene) {
  const { delaySec } = resolveStrike(previewCandidate, scene);
  return `sound arrives in ${quantity(delaySec, "s", 1)}`;
}
