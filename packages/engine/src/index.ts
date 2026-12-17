// Public entry point for the audio engine.

export const ENGINE_VERSION = 1;

export { cos, exp2, log2, pow, sin, tanh } from "./dsp/math";
export { hash, Rng } from "./dsp/rng";
export { Engine, type EngineEvent, type EngineOptions } from "./engine";
export {
  acceptStrike,
  effectiveThunderRate,
  type LightningCandidate,
  resolveStrike,
} from "./thunder/strike";
export { writeWav } from "./wav";
