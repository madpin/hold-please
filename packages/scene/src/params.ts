// Scene parameter definitions and display metadata.
import { randomBytes } from "@noble/hashes/utils.js";

type Metadata = {
  label: string;
  available: boolean;
  level?: "simple" | "advanced";
  unit: string;
};

type NumberParam = Metadata & {
  kind: "number";
  min: number;
  max: number;
  default: number | (() => number);
  integer: boolean;
};

type ChoiceParam<Values extends readonly [string, ...string[]]> = Metadata & {
  kind: "choice";
  values: Values;
  default: Values[number];
};

type BooleanParam = Metadata & {
  kind: "boolean";
  default: boolean;
};

export type Parameter =
  | NumberParam
  | ChoiceParam<readonly [string, ...string[]]>
  | BooleanParam;

function number(
  label: string,
  min: number,
  max: number,
  defaultValue: NumberParam["default"],
  unit = "",
  integer = false,
): NumberParam {
  return {
    kind: "number",
    label,
    min,
    max,
    default: defaultValue,
    unit,
    integer,
    available: false,
  };
}

function choice<const Values extends readonly [string, ...string[]]>(
  label: string,
  values: Values,
  defaultValue: NoInfer<Values[number]>,
): ChoiceParam<Values> {
  return {
    kind: "choice",
    label,
    values,
    default: defaultValue,
    unit: "",
    available: false,
  };
}

function randomSeed(): number {
  return new DataView(randomBytes(4).buffer).getUint32(0);
}

export const PARAMS = {
  seed: number("Seed", 0, 0xffff_ffff, randomSeed, "", true),
  rain: {
    intensity: { ...number("Intensity", 0, 1, 0.5), available: true },
    distance: { ...number("Distance", 0, 1, 0.25), available: true },
    dropSize: { ...number("Drop size", 0.5, 2, 1, "×"), available: true },
    variability: { ...number("Variability", 0, 1, 0.35), available: true },
    width: { ...number("Width", 0, 1, 0.7), available: true },
    closeness: { ...number("Closeness", 0, 1, 0.5), available: true },
  },
  surfaces: {
    water: { ...number("Water", 0, 1, 0.3, "weight"), available: true },
    plants: { ...number("Plants", 0, 1, 0.4, "weight"), available: true },
    asphalt: { ...number("Asphalt", 0, 1, 0.2, "weight"), available: true },
    window: { ...number("Window", 0, 1, 0, "weight"), available: true },
    metal: { ...number("Metal", 0, 1, 0, "weight"), available: true },
    canvas: { ...number("Canvas", 0, 1, 0, "weight"), available: true },
    umbrella: { ...number("Umbrella", 0, 1, 0, "weight"), available: true },
    wood: { ...number("Wood", 0, 1, 0, "weight"), available: true },
    gutter: { ...number("Gutter", 0, 1, 0, "weight"), available: true },
  },
  thunder: {
    rate: { ...number("Rate", 0, 60, 1, "strikes/min"), available: true },
    distance: { ...number("Distance", 0.1, 40, 3, "km"), available: true },
    spread: { ...number("Spread", 0, 3.2, 0.5), available: true },
    power: { ...number("Power", 0, 1, 0.6), available: true },
    roll: { ...number("Roll", 0, 1, 0.5), available: true },
    delayMode: {
      ...choice("Sound delay", ["realistic", "compressed"], "realistic"),
      available: true,
    },
  },
  wind: {
    speed: { ...number("Speed", 0, 1, 0.2), available: true },
    gustiness: { ...number("Gustiness", 0, 1, 0.4), available: true },
    direction: { ...number("Direction", -1, 1, 0), available: true },
    howl: { ...number("Howl", 0, 1, 0.1), available: true },
    rustle: { ...number("Rustle", 0, 1, 0.3), available: true },
  },
  env: {
    listener: {
      ...choice(
        "Listener",
        ["open", "porch", "indoors", "car", "tent"],
        "open",
      ),
      available: true,
    },
    space: {
      ...choice(
        "Space",
        ["auto", "field", "street", "forest", "room", "car", "none"],
        "auto",
      ),
      available: true,
    },
    temperature: {
      ...number("Temperature", -10, 40, 15, "°C"),
      available: true,
    },
    reverb: { ...number("Reverb", 0, 1, 0.5), available: true },
  },
  director: {
    evolution: {
      ...choice(
        "Evolution",
        ["static", "building", "passing", "random"],
        "random",
      ),
      available: true,
    },
    arcMin: { ...number("Arc length", 5, 180, 20, "min"), available: true },
    loop: {
      kind: "boolean",
      label: "Loop",
      default: true,
      unit: "",
      available: true,
    } satisfies BooleanParam,
    windCoupling: { ...number("Wind coupling", 0, 1, 0.5), available: true },
  },
  master: {
    tone: { ...number("Tone", -1, 1, 0), available: true },
  },
  visual: {
    timeOfDay: number("Time of day", 0, 24, 22, "h"),
    flash: number("Flash", 0, 1, 0.8),
    glass: number("Glass", 0, 1, 0.7),
    blur: number("Blur", 0, 1, 0.6),
  },
} as const;
