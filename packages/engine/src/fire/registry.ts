/**
 * Factories allocate state once. rng(offset,index) selects FIRE_BASE + spec.code + offset.
 * block(drive) sets gate.target (0 or 1) from the current controls; it runs even
 * when closed. Each absolute 128-frame block calls step() and render() for open
 * or fading gates, in registry order. Components multiply by gate.gain[i] and their
 * own trim and add to buses (low.mid is mono). Gust writes drive.gust. Crackle and
 * foley may publish visual events via ring.emit. Excitation producers append at/amp
 * before the stove reads them. Drive and bus arrays are borrowed for one block.
 * Curves outside a chunk use burn/heat 0.7, mass 1 and gust/draft 0.5.
 */
import type { Rng } from "../dsp/rng";
import { createBed } from "./bed";
import { createCandle } from "./candle";
import { createCoal } from "./coal";
import { createCrackle } from "./crackle";
import type { FireBuses, FireDrive, Quality } from "./drive";
import { createElectric } from "./electric";
import type { FireEventRing } from "./events";
import { createFlue } from "./flue";
import { createFoley } from "./foley";
import { createGas } from "./gas";
import type { Gate } from "./gate";
import { createGust } from "./gust";
import { FIRE_CODES } from "./ids";
import { createStove } from "./stove";

export interface FireComponentInit {
  rate: number;
  seed: number;
  quality: Quality;
  ring: FireEventRing;
  rng(codeOffset: number, index: number): Rng;
}
export interface FireComponent {
  readonly gate: Gate;
  block(drive: FireDrive): void;
  render(drive: FireDrive, bus: FireBuses): void;
}
export interface FireComponentSpec {
  id: string;
  code: number;
  create(init: FireComponentInit): FireComponent;
}
export const FIRE_COMPONENTS: readonly FireComponentSpec[] = [
  { id: "gust", code: FIRE_CODES.gust, create: createGust },
  { id: "bed", code: FIRE_CODES.roar, create: createBed },
  { id: "crackle", code: FIRE_CODES.tick, create: createCrackle },
  { id: "gas", code: FIRE_CODES.gas, create: createGas },
  { id: "coal", code: FIRE_CODES.coal, create: createCoal },
  { id: "electric", code: FIRE_CODES.electric, create: createElectric },
  { id: "candle", code: FIRE_CODES.candle, create: createCandle },
  { id: "stove", code: FIRE_CODES.thermal, create: createStove },
  { id: "flue", code: FIRE_CODES.flue, create: createFlue },
  { id: "foley", code: FIRE_CODES.kettle, create: createFoley },
];
