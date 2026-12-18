// Fire parameter definitions and display metadata.
import type { Parameter } from "../params";

type Level = NonNullable<Parameter["level"]>;

function number(
  label: string,
  level: Level,
  defaultValue: number,
  min = 0,
  max = 1,
  unit = "",
) {
  return {
    kind: "number",
    label,
    level,
    min,
    max,
    default: defaultValue,
    unit,
    integer: false,
    available: true,
  } as const satisfies Parameter;
}

function choice<const Values extends readonly [string, ...string[]]>(
  label: string,
  level: Level,
  values: Values,
  defaultValue: NoInfer<Values[number]>,
) {
  return {
    kind: "choice",
    label,
    level,
    values,
    default: defaultValue,
    unit: "",
    available: true,
  } as const satisfies Parameter;
}

export const FIRE_PARAMS = {
  fire: {
    intensity: number("Intensity", "simple", 0.6),
    size: number("Size", "simple", 0.4),
    distance: number("Distance", "simple", 2.5, 0.3, 30, "m"),
    housing: choice(
      "Housing",
      "simple",
      [
        "hearth",
        "stove",
        "wall",
        "pit",
        "chiminea",
        "camp",
        "candle",
        "torch",
        "forge",
        "sauna",
      ],
      "hearth",
    ),
  },
  fuel: {
    species: choice(
      "Wood",
      "simple",
      ["mixed", "pine", "oak", "birch", "cedar", "fruit"],
      "mixed",
    ),
    logSize: number("Log size", "advanced", 14, 4, 40, "cm"),
    moisture: number("Dampness", "simple", 0.15, 0, 1, "% MC"),
    resin: number("Resin", "advanced", 0.3),
    gas: number("Gas", "advanced", 0),
    coal: number("Coal", "advanced", 0),
    electric: number("Electric", "advanced", 0),
  },
  burn: {
    crackle: number("Crackle", "simple", 0.6),
    pop: number("Pop size", "advanced", 0.5),
    roar: number("Body", "advanced", 0.6),
    hiss: number("Hiss", "advanced", 0.3),
    flicker: number("Flicker", "advanced", 0.5),
    width: number("Stereo width", "advanced", 0.5),
  },
  stove: {
    door: number("Door", "simple", 1),
    iron: number("Iron ticking", "advanced", 0.5),
    air: number("Air vent", "advanced", 0.5),
  },
  flue: {
    draft: number("Draft", "advanced", 0.4),
    moan: number("Flue moan", "advanced", 0.2),
    length: number("Flue length", "advanced", 5, 2, 12, "m"),
  },
  room: {
    kind: choice(
      "Room",
      "simple",
      ["living", "cabin", "hall", "outdoors"],
      "living",
    ),
    size: number("Room size", "advanced", 0.4),
    windowOpen: number("Window ajar", "advanced", 0),
  },
  foley: {
    poker: number("Poker", "simple", 0),
    kettle: number("Kettle", "simple", 0),
    clock: number("Clock", "simple", 0),
    purr: number("Cat purr", "simple", 0),
    night: number("Night ambience", "simple", 0),
  },
  life: {
    mode: choice(
      "Lifecycle",
      "simple",
      ["tended", "steady", "sleep"],
      "tended",
    ),
    start: choice(
      "Start",
      "advanced",
      ["kindle", "burning", "embers"],
      "burning",
    ),
    arcMin: number("Cycle length", "advanced", 25, 5, 120, "min"),
    logs: number("Log feeding", "advanced", 0.5),
    collapse: number("Settling", "advanced", 0.5),
    sleepMin: number("Sleep burn-down", "advanced", 60, 10, 480, "min"),
  },
  look: {
    glow: number("Ember glow", "advanced", 0.6),
    smoke: number("Smoke", "advanced", 0.4),
    sparks: number("Sparks", "advanced", 0.5),
    haze: number("Heat haze", "advanced", 0.5),
    tint: choice(
      "Flame tint",
      "advanced",
      ["natural", "amber", "rose", "violet", "green", "blue"],
      "natural",
    ),
  },
} as const;

export const FOLEY_TOGGLE_LEVEL = {
  poker: 0.5,
  kettle: 0.5,
  clock: 0.4,
  purr: 0.4,
  night: 0.5,
} as const;

export type FireGroup = keyof typeof FIRE_PARAMS;

export const FIRE_GROUPS = [
  "fire",
  "fuel",
  "burn",
  "stove",
  "flue",
  "room",
  "foley",
  "life",
  "look",
] as const satisfies readonly FireGroup[];

type ParameterValue<P extends Parameter> = P extends { kind: "number" }
  ? number
  : P extends { kind: "choice"; values: readonly string[] }
    ? P["values"][number]
    : boolean;

type GroupValues<Group extends Record<string, Parameter>> = {
  -readonly [Key in keyof Group]: ParameterValue<Group[Key]>;
};

export type FireParams = {
  [Group in FireGroup]: GroupValues<(typeof FIRE_PARAMS)[Group]>;
};
