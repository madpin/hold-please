// Housing composition, room layers and pass lifecycle on the shared canvas.
import type { FireParams, FireTimelineChunk } from "@hold-please/scene";
import type { VisualParams } from "../params";
import type { Quality, Tier } from "../quality";
import type { TimedFireEvent } from "./events";
import type { FireStep } from "./governor";
import type { fireParams } from "./params";
export type RGB = readonly [number, number, number];
export type Pass =
  | "room"
  | "log"
  | "flame"
  | "smoke"
  | "particles"
  | "haze"
  | "fire-composite";
export interface Housing {
  camera: readonly [number, number, number];
  light: readonly [number, number, number];
  flame: string;
  bed: string;
  surround: string;
  passes: readonly Pass[];
  factories?: Partial<Record<Pass, CreatePass>>;
}
export interface Room {
  layers: readonly string[];
  reflectance: RGB;
  create?: CreatePass;
  factories?: Partial<Record<Pass, CreatePass>>;
}
export interface Frame {
  width: number;
  height: number;
  time: number;
  seed: number;
  tier: Tier;
  qualityStep: FireStep;
  events: readonly TimedFireEvent[];
  uniforms: ReturnType<typeof fireParams>;
  housing: Housing;
  room: Room;
  reduction: number;
  phase: number;
  dim: number;
  presented?: boolean;
  // Pass outputs are owned by their producer and valid until its next draw.
  textures: Map<Pass, WebGLTexture>;
  window: Partial<VisualParams> | null;
}
export type CreatePass = (
  gl: WebGL2RenderingContext,
  sources: Readonly<Record<string, string>>,
) => { draw(frame: Frame): void; destroy(): void };
export interface FireOptions {
  params: FireParams;
  curves?: FireTimelineChunk["curves"];
  seed?: number;
  clock?: () => number;
  quality?: Quality;
  reducedMotion?: boolean;
  dim?: number;
}
