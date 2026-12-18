// Public entry point for the audio engine.

export const ENGINE_VERSION = 1;

export type {
  AnyScene,
  FireParams,
  FireTimelineChunk,
} from "../../scene/src/index";
export { cos, exp2, log2, pow, sin, tanh } from "./dsp/math";
export { hash, Rng } from "./dsp/rng";
export type { DeepPartial } from "./engine";
export { Engine, type EngineEvent, type EngineOptions } from "./engine";
export type { FireBuses, FireDrive } from "./fire/drive";
export { type FireEngineEvent, FireEventRing } from "./fire/events";
export { Gate } from "./fire/gate";
export { FIRE_BASE, FIRE_CODES } from "./fire/ids";
export {
  FIRE_COMPONENTS,
  type FireComponent,
  type FireComponentInit,
  type FireComponentSpec,
} from "./fire/registry";
export { FireVoice } from "./fire/voice";
export { PAIR_TRIM_DB } from "./gain-staging";
export {
  acceptStrike,
  effectiveThunderRate,
  type LightningCandidate,
  resolveStrike,
} from "./thunder/strike";
export { writeWav } from "./wav";
