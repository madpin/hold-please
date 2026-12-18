// Scene v2 validation, conversion, and canonical serialization.
import { z } from "zod";
import { canonicalSceneJSON, sha256Hex } from "./canonical";
import { FIRE_COST } from "./fire/cost";
import { FIRE_PARAMS, type FireParams } from "./fire/params";
import { LAYER_TYPES } from "./layers";
import {
  createDefaultScene,
  type Scene,
  SceneSchema,
  upgradeScene,
} from "./model";
import { PARAMS, type Parameter } from "./params";

const SHARED_GROUPS = ["env", "wind", "director", "master", "visual"] as const;
const MIN_GAIN = -24;
const MAX_GAIN = 6;
const MAX_NAME_LENGTH = 60;
const CONTROL_CHARACTERS = /\p{Cc}/gu;
const DEFAULT_SEED = 0;

function pick<T, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, source[key]])) as Pick<
    T,
    K
  >;
}

type ParameterGroups = Record<string, Record<string, Parameter>>;

type FireGroupShape<Group extends keyof FireParams> = {
  [Key in keyof FireParams[Group]]: z.ZodDefault<
    z.ZodType<FireParams[Group][Key], FireParams[Group][Key]>
  >;
};

function fireGroupSchema<Group extends keyof FireParams>(group: Group) {
  const shape = Object.fromEntries(
    Object.entries(FIRE_PARAMS[group]).map(([key, param]) => [
      key,
      param.kind === "choice"
        ? z.enum(param.values).default(param.default)
        : z.number().min(param.min).max(param.max).default(param.default),
    ]),
  ) as unknown as FireGroupShape<Group>;
  return z
    .strictObject(shape)
    .prefault({} as z.input<z.ZodObject<FireGroupShape<Group>>>);
}

type FireGroupSchemas = {
  [Group in keyof FireParams]: ReturnType<typeof fireGroupSchema<Group>>;
};

const fireGroupSchemas = Object.fromEntries(
  LAYER_TYPES.fire.groups.map((group) => [group, fireGroupSchema(group)]),
) as FireGroupSchemas;

const layerMetaShape = {
  gain: z.number().min(MIN_GAIN).max(MAX_GAIN).default(0),
  mute: z.boolean().default(false),
  solo: z.boolean().default(false),
};

const rainLayerSchema = z.strictObject({
  type: z.literal("rain"),
  ...layerMetaShape,
  params: z
    .strictObject(pick(SceneSchema.shape, LAYER_TYPES.rain.groups))
    .prefault({}),
});

const fireLayerSchema = z.strictObject({
  type: z.literal("fire"),
  ...layerMetaShape,
  params: z.strictObject(fireGroupSchemas).prefault({}),
});

type FuelBlend = Pick<FireParams["fuel"], "gas" | "coal" | "electric">;

function fuelSum({ gas, coal, electric }: FuelBlend): number {
  return gas + coal + electric;
}

export const MixSchema = z
  .strictObject({
    v: z.literal(2),
    name: SceneSchema.shape.name,
    seed: z
      .number()
      .int()
      .min(PARAMS.seed.min)
      .max(PARAMS.seed.max)
      .default(DEFAULT_SEED),
    shared: z.strictObject(pick(SceneSchema.shape, SHARED_GROUPS)).prefault({}),
    layers: z
      .array(z.discriminatedUnion("type", [rainLayerSchema, fireLayerSchema]))
      .max(LAYER_TYPES.rain.maxLayers + LAYER_TYPES.fire.maxLayers)
      .refine(
        (layers) =>
          new Set(layers.map(({ type }) => type)).size === layers.length,
        "Duplicate layer type",
      )
      .default([]),
  })
  .refine(
    ({ layers }) =>
      layers.every(
        (layer) => layer.type !== "fire" || fuelSum(layer.params.fuel) <= 1,
      ),
    {
      path: ["layers"],
      message: "Gas, coal, and electric must sum to at most 1",
    },
  );

export type Mix = z.infer<typeof MixSchema>;
export type AnyScene = Scene | Mix;
export type LayerMeta = z.infer<z.ZodObject<typeof layerMetaShape>>;
export type FireLayer = z.infer<typeof fireLayerSchema>;

type Layers = { rain: LayerMeta | null; fire: FireLayer | null };

const UNITY: LayerMeta = { gain: 0, mute: false, solo: false };

export function liftV1(scene: Scene): Mix {
  return {
    v: 2,
    name: scene.name,
    seed: scene.seed,
    shared: pick(scene, SHARED_GROUPS),
    layers: [
      { type: "rain", ...UNITY, params: pick(scene, LAYER_TYPES.rain.groups) },
    ],
  };
}

export function lowerToV1(mix: Mix): Scene | null {
  const [rain] = mix.layers;
  if (
    mix.layers.length !== 1 ||
    rain?.type !== "rain" ||
    rain.gain !== 0 ||
    rain.mute ||
    rain.solo
  ) {
    return null;
  }
  return {
    v: 1,
    name: mix.name,
    seed: mix.seed,
    ...mix.shared,
    ...rain.params,
  };
}

export function composeMix(base: Scene, layers: Layers): AnyScene {
  const mix = liftV1(base);
  if (layers.rain === null) {
    mix.layers = [];
  } else {
    mix.layers = [
      {
        type: "rain",
        params: pick(base, LAYER_TYPES.rain.groups),
        ...pick(layers.rain, ["gain", "mute", "solo"]),
      },
    ];
  }
  if (layers.fire !== null) mix.layers.push(layers.fire);
  return lowerToV1(mix) ?? mix;
}

export function splitMix(any: AnyScene): { base: Scene; layers: Layers } {
  const mix = any.v === 1 ? liftV1(any) : any;
  const rain = mix.layers.find((layer) => layer.type === "rain");
  const fire = mix.layers.find((layer) => layer.type === "fire");
  return {
    base: {
      ...(rain?.params ??
        pick(createDefaultScene(mix.seed), LAYER_TYPES.rain.groups)),
      ...mix.shared,
      v: 1,
      name: mix.name,
      seed: mix.seed,
    },
    layers: {
      rain: rain ? pick(rain, ["gain", "mute", "solo"]) : null,
      fire: fire ?? null,
    },
  };
}

function read(input: unknown, key: string): unknown {
  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input) ||
    !Object.hasOwn(input, key)
  ) {
    return undefined;
  }
  return (input as Record<string, unknown>)[key];
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
): number | undefined {
  return typeof value === "number" && !Number.isNaN(value)
    ? Math.max(min, Math.min(max, value))
    : undefined;
}

function clampParameter(value: unknown, param: Parameter): unknown {
  switch (param.kind) {
    case "number": {
      const bounded = clampNumber(value, param.min, param.max);
      return bounded !== undefined && param.integer
        ? Math.trunc(bounded)
        : bounded;
    }
    case "choice":
      return typeof value === "string" && param.values.includes(value)
        ? value
        : undefined;
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
  }
}

function clampGroups(input: unknown, groups: ParameterGroups) {
  return Object.fromEntries(
    Object.entries(groups).map(([group, params]) => {
      const values = read(input, group);
      return [
        group,
        Object.fromEntries(
          Object.entries(params).map(([key, param]) => [
            key,
            clampParameter(read(values, key), param),
          ]),
        ),
      ];
    }),
  );
}

const sharedParams = pick(PARAMS, SHARED_GROUPS);
const rainParams = pick(PARAMS, LAYER_TYPES.rain.groups);

function normalizeFuel(fuel: FireParams["fuel"]): void {
  const sum = fuelSum(fuel);
  if (sum <= 1) return;
  const scale = 1 / sum;
  fuel.gas *= scale;
  fuel.coal *= scale;
  fuel.electric *= scale;

  // Rounded components can sum above 1 and trigger a second normalization.
  if (fuelSum(fuel) > 1) {
    const largest = (["gas", "coal", "electric"] as const).reduce((a, b) =>
      fuel[a] >= fuel[b] ? a : b,
    );
    fuel[largest] -= Number.EPSILON;
  }
}

export function clampMix(input: unknown): Mix {
  const name = read(input, "name");
  const rawLayers = read(input, "layers");
  const layers: Mix["layers"] = [];
  const seen = new Set<string>();

  for (const layer of Array.isArray(rawLayers) ? rawLayers : []) {
    const type = read(layer, "type");
    if ((type !== "rain" && type !== "fire") || seen.has(type)) continue;
    seen.add(type);
    const mute = read(layer, "mute");
    const solo = read(layer, "solo");
    const metadata = {
      gain: clampNumber(read(layer, "gain"), MIN_GAIN, MAX_GAIN),
      mute: typeof mute === "boolean" ? mute : undefined,
      solo: typeof solo === "boolean" ? solo : undefined,
    };
    const params = read(layer, "params");
    if (type === "rain") {
      layers.push(
        rainLayerSchema.parse({
          type,
          ...metadata,
          params: clampGroups(params, rainParams),
        }),
      );
    } else {
      const fire = fireLayerSchema.parse({
        type,
        ...metadata,
        params: clampGroups(params, FIRE_PARAMS),
      });
      normalizeFuel(fire.params.fuel);
      layers.push(fire);
    }
    if (seen.size === Object.keys(LAYER_TYPES).length) break;
  }

  return MixSchema.parse({
    v: 2,
    name:
      typeof name === "string"
        ? name
            .replace(CONTROL_CHARACTERS, "")
            .trim()
            .slice(0, MAX_NAME_LENGTH)
            .trimEnd()
        : undefined,
    seed: clampParameter(read(input, "seed"), PARAMS.seed),
    shared: clampGroups(read(input, "shared"), sharedParams),
    layers,
  });
}

export function upgradeAnyScene(json: string | object): Mix {
  const input: unknown = typeof json === "string" ? JSON.parse(json) : json;
  const version = read(input, "v");
  switch (version) {
    case undefined:
    case 0:
    case 1:
      return liftV1(upgradeScene(input));
    case 2: {
      const parsed = MixSchema.safeParse(input);
      return parsed.success ? parsed.data : clampMix(input);
    }
    default:
      throw new Error("Unsupported scene schema version");
  }
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => [key, sortKeys(entry)]),
  );
}

export function canonicalMixJSON(any: AnyScene): string {
  if (any.v === 1) return canonicalSceneJSON(any);
  const mix = MixSchema.parse(any);
  const scene = lowerToV1(mix);
  if (scene) return canonicalSceneJSON(scene);
  mix.layers.sort(
    (a, b) => LAYER_TYPES[a.type].order - LAYER_TYPES[b.type].order,
  );
  return JSON.stringify(sortKeys(mix));
}

export function hashMix(any: AnyScene): string {
  return sha256Hex(canonicalMixJSON(any));
}

export function renderCost(mix: Mix): number {
  const hasSolo = mix.layers.some((layer) => layer.solo);
  return mix.layers.reduce((cost, layer) => {
    if (layer.mute || (hasSolo && !layer.solo)) return cost;
    return cost + (layer.type === "rain" ? 1 : FIRE_COST);
  }, 0);
}
