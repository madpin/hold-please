// Completion text extraction and scene normalization.
import {
  canonicalSceneJSON,
  clampScene,
  SceneSchema,
} from "@hold-please/scene";
import { SCENE_MAX_BYTES } from "../scenes";
import { groups } from "./llm-schema";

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
