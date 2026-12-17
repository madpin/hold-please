// Scene validation, defaults, input normalization, and migrations.
import { z } from "zod";
import { PARAMS, type Parameter } from "./params";

export const SCENE_VERSION = 1;
const DEFAULT_NAME = "Rain";
const MAX_NAME_LENGTH = 60;
const CONTROL_CHARACTERS = /\p{Cc}/gu;

const { seed, ...groups } = PARAMS;

type ParameterValue<P extends Parameter> = P extends { kind: "number" }
  ? number
  : P extends { kind: "choice"; values: readonly string[] }
    ? P["values"][number]
    : boolean;

type FieldSchema<P extends Parameter> = z.ZodDefault<
  z.ZodType<ParameterValue<P>, ParameterValue<P>>
>;

type Shape<T extends Record<string, Parameter>> = {
  [K in keyof T]: FieldSchema<T[K]>;
};

function parameterSchema<P extends Parameter>(param: P): FieldSchema<P>;
function parameterSchema(param: Parameter) {
  switch (param.kind) {
    case "number": {
      const schema = z.number().min(param.min).max(param.max);
      const defaultValue = param.default;
      return (param.integer ? schema.int() : schema).default(() =>
        typeof defaultValue === "function" ? defaultValue() : defaultValue,
      );
    }
    case "choice":
      return z.enum(param.values).default(param.default);
    case "boolean":
      return z.boolean().default(param.default);
  }
}

function groupSchema<T extends Record<string, Parameter>>(params: T) {
  const shape = Object.fromEntries(
    Object.entries(params).map(([key, param]) => [key, parameterSchema(param)]),
  ) as Shape<T>;
  return z.strictObject(shape).prefault({} as z.input<z.ZodObject<Shape<T>>>);
}

type GroupSchemas = {
  [K in keyof typeof groups]: ReturnType<
    typeof groupSchema<(typeof groups)[K]>
  >;
};

const groupSchemas = Object.fromEntries(
  Object.entries(groups).map(([group, params]) => [group, groupSchema(params)]),
) as GroupSchemas;

export const SceneSchema = z.strictObject({
  v: z.literal(SCENE_VERSION).default(SCENE_VERSION),
  name: z
    .string()
    .max(MAX_NAME_LENGTH)
    .refine(
      (value) => value === value.replace(CONTROL_CHARACTERS, ""),
      "Expected plain text",
    )
    .default(DEFAULT_NAME),
  seed: parameterSchema(seed),
  ...groupSchemas,
});

export type Scene = z.output<typeof SceneSchema>;
export type SceneInput = z.input<typeof SceneSchema>;

export function createDefaultScene(seed?: number): Scene {
  return SceneSchema.parse({ seed });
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

function clampParameter(
  input: unknown,
  param: Parameter,
): number | string | boolean | undefined {
  switch (param.kind) {
    case "number": {
      if (typeof input !== "number" || Number.isNaN(input)) return undefined;
      const bounded = Math.min(param.max, Math.max(param.min, input));
      return param.integer ? Math.trunc(bounded) : bounded;
    }
    case "choice":
      return typeof input === "string" && param.values.includes(input)
        ? input
        : undefined;
    case "boolean":
      return typeof input === "boolean" ? input : undefined;
  }
}

export function clampScene(input: unknown): Scene {
  const name = read(input, "name");
  const values = Object.fromEntries(
    Object.entries(groups).map(([group, params]) => {
      const groupInput = read(input, group);
      return [
        group,
        Object.fromEntries(
          Object.entries(params).map(([key, param]) => [
            key,
            clampParameter(read(groupInput, key), param),
          ]),
        ),
      ];
    }),
  );

  return SceneSchema.parse({
    ...values,
    name:
      typeof name === "string"
        ? name
            .replace(CONTROL_CHARACTERS, "")
            .trim()
            .slice(0, MAX_NAME_LENGTH)
            .trimEnd()
        : undefined,
    seed: clampParameter(read(input, "seed"), seed),
  });
}

export function upgradeScene(json: unknown): Scene {
  const input: unknown = typeof json === "string" ? JSON.parse(json) : json;
  const version = read(input, "v");
  if (version !== undefined && version !== 0 && version !== SCENE_VERSION) {
    throw new Error("Unsupported scene schema version");
  }
  if (version === SCENE_VERSION) {
    const parsed = SceneSchema.safeParse(input);
    if (parsed.success) return parsed.data;
  }
  return clampScene(input);
}
