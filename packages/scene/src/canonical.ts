// Canonical scene JSON and SHA-256 identifiers.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { type SceneInput, SceneSchema } from "./model";

function sortKeys(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, sortKeys(object[key])]),
  );
}

export function canonicalSceneJSON(
  input: SceneInput & { seed: number },
): string {
  return JSON.stringify(sortKeys(SceneSchema.parse(input)));
}

export function sha256Hex(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

export function hashScene(input: SceneInput & { seed: number }): string {
  return sha256Hex(canonicalSceneJSON(input));
}
