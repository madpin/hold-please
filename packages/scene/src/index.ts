// Public scene package exports.
export { getPreset, PRESETS, type PresetId } from "../presets";
export { canonicalSceneJSON, hashScene } from "./canonical";
export {
  DIRECTOR_VERSION,
  type DirectorSlice,
  director,
  directorSlice,
  directorSliceHash,
  type GustCandidate,
  type LightningCandidate,
  noise1d,
  type TimelineChunk,
} from "./director";
export { formatParameterValue, type ParameterPath } from "./display";
export * from "./fire";
export { LAYER_TYPES, MAX_LAYERS } from "./layers";
export {
  type AnyScene,
  canonicalMixJSON,
  clampMix,
  composeMix,
  type FireLayer,
  hashMix,
  type LayerMeta,
  liftV1,
  lowerToV1,
  type Mix,
  MixSchema,
  renderCost,
  splitMix,
  upgradeAnyScene,
} from "./mix";
export {
  clampScene,
  createDefaultScene,
  SCENE_VERSION,
  type Scene,
  type SceneInput,
  SceneSchema,
  upgradeScene,
} from "./model";
export { PARAMS, type Parameter } from "./params";
export {
  MIN_RANGE_RATIO,
  thunderParamsFromRange,
  thunderRangeKm,
  thunderSigma,
} from "./thunder";
