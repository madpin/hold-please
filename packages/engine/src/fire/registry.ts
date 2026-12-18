/**
 * Factories allocate state once. rng(offset,index) selects FIRE_BASE + spec.code + offset.
 * Scheduled components update gate.target each block. Controls and events wake
 * sleeping components. Each 128-frame block calls step() and render() for open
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
  canSleep?: (drive: FireDrive) => boolean;
  create(init: FireComponentInit): FireComponent;
}
const untilControlsChange = () => true;

// Entries stay in registry order so producers always precede their consumers.
export class ComponentSchedule {
  readonly indices: number[];
  count: number;
  constructor(size: number) {
    this.indices = Array.from({ length: size }, (_, i) => i);
    this.count = size;
  }
  wake() {
    if (this.count === this.indices.length) return;
    this.count = this.indices.length;
    for (let i = 0; i < this.count; i++) this.indices[i] = i;
  }
  sleep(slot: number) {
    this.count--;
    for (let i = slot; i < this.count; i++)
      this.indices[i] = this.indices[i + 1];
  }
}

export const FIRE_COMPONENTS: readonly FireComponentSpec[] = [
  { id: "gust", code: FIRE_CODES.gust, create: createGust },
  {
    id: "bed",
    code: FIRE_CODES.roar,
    create: createBed,
    canSleep: untilControlsChange,
  },
  {
    id: "crackle",
    code: FIRE_CODES.tick,
    create: createCrackle,
    canSleep: untilControlsChange,
  },
  {
    id: "gas",
    code: FIRE_CODES.gas,
    create: createGas,
    canSleep: untilControlsChange,
  },
  {
    id: "coal",
    code: FIRE_CODES.coal,
    create: createCoal,
    canSleep: untilControlsChange,
  },
  {
    id: "electric",
    code: FIRE_CODES.electric,
    create: createElectric,
    canSleep: untilControlsChange,
  },
  {
    id: "candle",
    code: FIRE_CODES.candle,
    create: createCandle,
    canSleep: untilControlsChange,
  },
  {
    id: "stove",
    code: FIRE_CODES.thermal,
    create: createStove,
    canSleep: (d) => d.d.metal <= 0,
  },
  {
    id: "flue",
    code: FIRE_CODES.flue,
    create: createFlue,
    canSleep: untilControlsChange,
  },
  {
    id: "foley",
    code: FIRE_CODES.kettle,
    create: createFoley,
    canSleep: untilControlsChange,
  },
];
