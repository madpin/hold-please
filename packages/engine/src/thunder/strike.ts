// Lightning candidate thinning and strike resolution.
import type { Scene } from "../../../scene/src/index";
import { exp2, LN2, pow } from "../dsp/math";
import { Rng } from "../dsp/rng";
import { ThunderPlan } from "./plan";

export interface LightningCandidate {
  t?: number;
  type?: "lightning";
  u: number;
  z: number;
  beta: number;
  bearing: number;
  strokes: number;
  seed: number;
}
export interface ThunderScene {
  thunder: Scene["thunder"];
  env: Pick<Scene["env"], "temperature">;
  rain: Pick<Scene["rain"], "intensity">;
}
const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(x, hi));
function intensityGain(i: number) {
  return clamp((clamp(i, 0, 1) / 0.6) ** 2, 0.05, 2.5);
}
export function effectiveThunderRate(scene: ThunderScene, m: number) {
  return scene.thunder.rate * intensityGain(scene.rain.intensity * m);
}
export function acceptStrike(
  candidate: LightningCandidate,
  scene: ThunderScene,
  intensity: number,
  m = 1,
) {
  return (
    candidate.u <
    ((scene.thunder.rate / 12) * intensityGain(intensity * m)) / 2.5
  );
}
export function cutoff(meters: number) {
  return 6000 / (1 + 1.3 * pow(meters / 1000, 1.1)) + 90;
}
export function resolveStrike(
  candidate: LightningCandidate,
  scene: ThunderScene,
  tdist = 1,
  plan = new ThunderPlan(),
) {
  const { distance, spread, power, roll, delayMode } = scene.thunder;
  const rng = new Rng(candidate.seed);
  const distM = clamp(
    distance * 1000 * tdist * exp2(((0.25 + 0.5 * spread) * candidate.z) / LN2),
    100,
    40000,
  );
  const energy = 0.3 + 0.7 * candidate.beta;
  const L = clamp(
    3000 *
      exp2((0.5 * rng.normal()) / LN2) *
      (0.6 + 0.8 * power) *
      (0.5 + roll),
    300,
    12000,
  );
  const c = 331.3 + 0.606 * scene.env.temperature;
  plan.build(rng, distM, L, c, roll);
  return {
    distM,
    energy,
    L,
    c,
    level: power * energy * pow(1 + distM / 300, -0.9),
    fc: cutoff(distM),
    crackShare: 0.5 * clamp(1 - distM / 3000, 0, 1),
    delaySec: plan.min / (delayMode === "compressed" ? 4 * c : c),
    bearing: candidate.bearing,
    pan: candidate.bearing * (1 - distM / 40000),
    strokes: candidate.strokes,
    flashSeed: candidate.seed,
    plan,
  };
}
