// Required completion schemas and parameter descriptions: rain-only (v1) and layered mix.
import {
  FIRE_PARAMS,
  LAYER_TYPES,
  PARAMS,
  type Parameter,
} from "@hold-please/scene";

const { seed: _seed, ...groups } = PARAMS;

export { groups };

function field(p: Parameter) {
  switch (p.kind) {
    case "number":
      return {
        type: p.integer ? "integer" : "number",
        minimum: p.min,
        maximum: p.max,
      };
    case "choice":
      return { type: "string", enum: p.values };
    case "boolean":
      return { type: "boolean" };
  }
}
function object(properties: Record<string, unknown>) {
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}
function groupSchemas(source: Record<string, Record<string, Parameter>>) {
  return Object.fromEntries(
    Object.entries(source).map(([group, params]) => [
      group,
      object(
        Object.fromEntries(
          Object.entries(params).map(([key, p]) => [key, field(p)]),
        ),
      ),
    ]),
  );
}
export const sceneOutputSchema = object({
  name: { type: "string" },
  ...groupSchemas(groups),
});

const rainGroupNames: readonly string[] = LAYER_TYPES.rain.groups;
export const rainGroups = Object.fromEntries(
  Object.entries(groups).filter(([group]) => rainGroupNames.includes(group)),
);
export const sharedGroups = Object.fromEntries(
  Object.entries(groups).filter(([group]) => !rainGroupNames.includes(group)),
);
export const fireGroups: Record<
  string,
  Record<string, Parameter>
> = Object.fromEntries(LAYER_TYPES.fire.groups.map((g) => [g, FIRE_PARAMS[g]]));

const GAIN = { type: "number", minimum: -24, maximum: 6 };
// Strict schemas require every key, so an absent layer is null.
const layer = (source: Record<string, Record<string, Parameter>>) => ({
  anyOf: [
    object({
      gain: GAIN,
      mute: { type: "boolean" },
      solo: { type: "boolean" },
      params: object(groupSchemas(source)),
    }),
    { type: "null" },
  ],
});
export const mixOutputSchema = object({
  name: { type: "string" },
  notes: { type: "string" },
  shared: object(groupSchemas(sharedGroups)),
  rain: layer(rainGroups),
  fire: layer(fireGroups),
});
