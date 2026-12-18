// Completion text extraction and scene normalization.
import {
  type AnyScene,
  canonicalMixJSON,
  canonicalSceneJSON,
  clampMix,
  clampScene,
  createDefaultScene,
  liftV1,
  lowerToV1,
  type Parameter,
  SceneSchema,
} from "@hold-please/scene";
import { SCENE_MAX_BYTES } from "../scenes";
import { fireGroups, groups, rainGroups, sharedGroups } from "./llm-schema";

export class InvalidSceneOutput extends Error {}

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function completionText(content: unknown) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((p) =>
      record(p) &&
      (p.type === "text" || p.type === "output_text") &&
      typeof p.text === "string"
        ? [p.text]
        : [],
    )
    .join("");
}
export function parseObject(text: string): Record<string, unknown> {
  const start = text.indexOf("{");
  let depth = 0,
    quoted = false,
    escaped = false;
  for (let i = start; i >= 0 && i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        break;
      }
    }
  }
  throw new InvalidSceneOutput("Expected a complete JSON object");
}
export function normalize(input: Record<string, unknown>) {
  // clampScene fills missing fields but also defaults bad types. Preserve those
  // bad types for validation so the repair request identifies the actual field.
  const scene = clampScene({ ...input, seed: undefined });
  scene.name ||= "Rain";
  const values: Record<string, unknown> = { ...scene };
  if (input.name !== undefined && typeof input.name !== "string")
    values.name = input.name;
  const clamped: string[] = [];
  for (const group of Object.keys(groups) as (keyof typeof groups)[]) {
    const raw = input[group];
    if (raw === undefined) continue;
    if (!record(raw)) {
      values[group] = raw;
      continue;
    }
    const normalized: Record<string, unknown> = { ...scene[group] };
    for (const key of Object.keys(groups[group])) {
      if (!Object.hasOwn(raw, key)) continue;
      if (typeof normalized[key] === "number" && typeof raw[key] === "number") {
        if (normalized[key] !== raw[key]) clamped.push(`${group}.${key}`);
      } else normalized[key] = raw[key];
    }
    values[group] = normalized;
  }
  const parsed = SceneSchema.safeParse(values);
  if (!parsed.success)
    throw new InvalidSceneOutput(
      `Invalid value at ${parsed.error.issues[0].path.join(".")}`,
    );
  if (Buffer.byteLength(canonicalSceneJSON(parsed.data)) > SCENE_MAX_BYTES)
    throw new InvalidSceneOutput("Scene exceeds 8 KB");
  return { scene: parsed.data, clamped };
}

export const FIRE_DROPPED =
  "The fireplace is not enabled on this server, so the fire layer was dropped.";

// A model that ignores the v1 schema may still answer with a fire layer.
export function hasFireLayer(raw: Record<string, unknown>) {
  return (
    record(raw.fire) ||
    (Array.isArray(raw.layers) &&
      raw.layers.some((l) => record(l) && l.type === "fire"))
  );
}

function present(raw: unknown, path: string) {
  if (raw === undefined || raw === null) return undefined;
  if (!record(raw)) throw new InvalidSceneOutput(`Invalid value at ${path}`);
  return raw;
}
function changed(
  prefix: string,
  raw: Record<string, unknown> | undefined,
  out: Record<string, unknown>,
  clamped: string[],
) {
  for (const [group, values] of Object.entries(raw ?? {})) {
    const result = out[group];
    if (!record(values) || !record(result)) continue;
    for (const [key, value] of Object.entries(values))
      if (
        typeof value === "number" &&
        typeof result[key] === "number" &&
        result[key] !== value
      )
        clamped.push(`${prefix}${group}.${key}`);
  }
}

function fail(path: string): never {
  throw new InvalidSceneOutput(`Invalid value at ${path}`);
}
function meetsKind(value: unknown, p: Parameter) {
  switch (p.kind) {
    case "number":
      return typeof value === "number" && !Number.isNaN(value);
    case "choice":
      return typeof value === "string" && p.values.includes(value);
    case "boolean":
      return typeof value === "boolean";
  }
}
// clampMix defaults a wrong-typed value; report it instead so the repair names the field.
function checkTypes(
  prefix: string,
  raw: Record<string, unknown> | undefined,
  source: Record<string, Record<string, Parameter>>,
) {
  for (const [group, params] of Object.entries(source)) {
    const values = raw?.[group];
    if (values === undefined) continue;
    if (!record(values)) fail(`${prefix}${group}`);
    for (const [key, p] of Object.entries(params))
      if (values[key] !== undefined && !meetsKind(values[key], p))
        fail(`${prefix}${group}.${key}`);
  }
}
function checkMeta(type: string, raw: Record<string, unknown>) {
  if (raw.gain !== undefined && typeof raw.gain !== "number")
    fail(`${type}.gain`);
  for (const key of ["mute", "solo"])
    if (raw[key] !== undefined && typeof raw[key] !== "boolean")
      fail(`${type}.${key}`);
}

// Layered completion to a validated mix. A rain-only mix at unity comes back as a v1 scene.
// A layer field the model leaves out keeps the base scene's value.
export function normalizeMix(
  input: Record<string, unknown>,
  fire: boolean,
  base?: AnyScene,
) {
  const notes: string[] = [];
  const clamped: string[] = [];
  const shared = present(input.shared, "shared");
  const raws = {
    rain: present(input.rain, "rain"),
    fire: present(input.fire, "fire"),
  };
  if (raws.fire && !fire) {
    raws.fire = undefined;
    notes.push(FIRE_DROPPED);
  }
  const given = {
    rain: present(raws.rain?.params, "rain.params"),
    fire: present(raws.fire?.params, "fire.params"),
  };
  checkTypes("shared.", shared, sharedGroups);
  checkTypes("rain.", given.rain, rainGroups);
  checkTypes("fire.", given.fire, fireGroups);
  const kept = base && (base.v === 1 ? liftV1(base) : base);
  const layers = (["rain", "fire"] as const).flatMap((type) => {
    const raw = raws[type];
    if (!raw) return [];
    checkMeta(type, raw);
    const before = kept?.layers.find((l) => l.type === type);
    return [
      {
        type,
        gain: raw.gain ?? before?.gain,
        mute: raw.mute ?? before?.mute,
        solo: raw.solo ?? before?.solo,
        params: given[type],
      },
    ];
  });
  if (!layers.length)
    throw new InvalidSceneOutput("Expected at least one layer");
  const mix = clampMix({
    name: input.name,
    seed: createDefaultScene().seed,
    shared,
    layers,
  });
  if (!mix.name) mix.name = layers.map((l) => l.type).join(" and ");
  changed("shared.", shared, mix.shared, clamped);
  for (const layer of mix.layers)
    changed(`${layer.type}.`, given[layer.type], layer.params, clamped);
  if (Buffer.byteLength(canonicalMixJSON(mix)) > SCENE_MAX_BYTES)
    throw new InvalidSceneOutput("Scene exceeds 8 KB");
  const note = typeof input.notes === "string" ? input.notes.trim() : "";
  if (note) notes.unshift(note.slice(0, 200));
  // With the flag off only v1 scenes are accepted, so layer gain, mute and solo reset.
  if (!fire)
    for (const layer of mix.layers) {
      layer.gain = 0;
      layer.mute = false;
      layer.solo = false;
    }
  const scene: AnyScene = lowerToV1(mix) ?? mix;
  return { scene, clamped, notes };
}
