// Human-readable values for scene controls.
import { PARAMS, type Parameter } from "./params";

type Group = Exclude<keyof typeof PARAMS, "seed">;
export type ParameterPath =
  | "seed"
  | {
      [K in Group]: `${K}.${keyof (typeof PARAMS)[K] & string}`;
    }[Group];

function readParameter(path: ParameterPath): Parameter {
  if (path === "seed") return PARAMS.seed;
  const [group, key] = path.split(".") as [Group, string];
  return (PARAMS[group] as Record<string, Parameter>)[key];
}

export function formatParameterValue(
  path: ParameterPath,
  value: number | string | boolean,
): string {
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "string") return value;
  if (path === "rain.distance") return `${Math.round(2 * 400 ** value)} m`;
  if (path === "rain.intensity")
    return `${(0.2 * 250 ** value).toFixed(1)} mm/h`;

  const { unit } = readParameter(path);
  const number = new Intl.NumberFormat("en", {
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(value);
  return unit ? `${number} ${unit}` : number;
}
