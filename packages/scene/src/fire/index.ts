// Public fire scene exports.
export {
  FIRE_DIRECTOR_VERSION,
  type FireCurve,
  type FireDirectorEvent,
  type FireTimelineChunk,
} from "./chunk";
export { FIRE_COST } from "./cost";
export {
  fireDb,
  fireDiameter,
  flickerHz,
  HOUSINGS,
  housingEnclosure,
  isParamApplicable,
  moistureContentPercent,
  nearestPreset,
  nearestPresetStable,
  SPECIES,
  woodFraction,
} from "./derive";
export {
  FIRE_CHUNK_SECONDS,
  type FireDirectorSlice,
  fireDirector,
  fireSlice,
  fireSliceHash,
} from "./director";
export { type FireGenerationHint, generateFire } from "./generate";
export {
  FIRE_GROUPS,
  FIRE_PARAMS,
  type FireGroup,
  type FireParams,
  FOLEY_TOGGLE_LEVEL,
} from "./params";
export {
  FIRE_PRESETS,
  type FirePresetId,
  listPresets,
  MIX_PRESETS,
  type MixPresetId,
} from "./presets";
