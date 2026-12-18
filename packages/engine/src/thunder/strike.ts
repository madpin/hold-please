// Lightning candidate thinning and strike resolution.
import type { Scene } from "../../../scene/src/index";
import { exp2, LN2, log2, pow } from "../dsp/math";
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
/** Candidate strikes per minute the director generates; also the cap on accepted strikes. */
export const MAX_STRIKES_PER_MIN = 60;
function strikesPerMin(rate: number, intensity: number) {
  return Math.min(MAX_STRIKES_PER_MIN, rate * intensityGain(intensity));
}
export function effectiveThunderRate(scene: ThunderScene, m: number) {
  return strikesPerMin(scene.thunder.rate, scene.rain.intensity * m);
}
export function acceptStrike(
  candidate: LightningCandidate,
  scene: ThunderScene,
  intensity: number,
  m = 1,
) {
  return (
    candidate.u <
    strikesPerMin(scene.thunder.rate, intensity * m) / MAX_STRIKES_PER_MIN
  );
}
const NEAR_M = 100;
const FAR_M = 40000;
const FOLD_SPAN = log2(FAR_M / NEAR_M);
// A wide spread pushes some strikes past the limits. Folding them back keeps
// the mix of distances instead of piling every excess strike onto 100 m or 40 km.
function foldDistance(meters: number) {
  if (!(meters > 0)) return NEAR_M;
  if (meters === Infinity) return FAR_M;
  if (meters >= NEAR_M && meters <= FAR_M) return meters;
  const x = Math.abs(log2(meters / NEAR_M)) % (2 * FOLD_SPAN);
  return NEAR_M * exp2(x > FOLD_SPAN ? 2 * FOLD_SPAN - x : x);
}
export function cutoff(meters: number) {
  return 6000 / (1 + 1.3 * pow(meters / 1000, 1.1)) + 90;
}
export function strikeResult(plan: ThunderPlan) {
  return {
    distM: 0,
    energy: 0,
    L: 0,
    c: 0,
    level: 0,
    fc: 0,
    crackShare: 0,
    delaySec: 0,
    bearing: 0,
    pan: 0,
    strokes: 0,
    flashSeed: 0,
    plan,
  };
}
export function resolveStrike(
  candidate: LightningCandidate,
  scene: ThunderScene,
  tdist = 1,
  plan = new ThunderPlan(),
  result = strikeResult(plan),
  rng = new Rng(candidate.seed),
) {
  const { distance, spread, power, roll, delayMode } = scene.thunder;
  rng.reset(candidate.seed);
  const distM = foldDistance(
    distance * 1000 * tdist * exp2(((0.25 + 0.5 * spread) * candidate.z) / LN2),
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
  result.distM = distM;
  result.energy = energy;
  result.L = L;
  result.c = c;
  result.level = power * energy * pow(1 + distM / 300, -0.9);
  result.fc = cutoff(distM);
  result.crackShare = 0.5 * clamp(1 - distM / 3000, 0, 1);
  result.delaySec = plan.min / (delayMode === "compressed" ? 4 * c : c);
  result.bearing = candidate.bearing;
  result.pan = candidate.bearing * (1 - distM / 40000);
  result.strokes = candidate.strokes;
  result.flashSeed = candidate.seed;
  result.plan = plan;
  return result;
}
