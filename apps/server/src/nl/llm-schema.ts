// Required completion schema and parameter descriptions.
import { PARAMS, type Parameter } from "@hold-please/scene";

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
export const sceneOutputSchema = object({
  name: { type: "string" },
  ...Object.fromEntries(
    Object.entries(groups).map(([group, params]) => [
      group,
      object(
        Object.fromEntries(
          Object.entries(params).map(([key, p]) => [key, field(p)]),
        ),
      ),
    ]),
  ),
});
