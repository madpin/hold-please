// Available scene controls grouped by their parameter paths.
import { PARAMS, type Parameter, type ParameterPath } from "@hold-please/scene";

const layout: Record<string, string> = {
  rain: "Rain",
  surfaces: "Surfaces",
  thunder: "Thunder",
  wind: "Wind",
  env: "Environment",
  director: "Director",
};
export function groups(
  table: Record<string, Parameter | Record<string, Parameter>> = PARAMS,
) {
  const result: Record<string, { path: ParameterPath; param: Parameter }[]> =
    {};
  for (const [section, value] of Object.entries(table)) {
    const name = layout[section] ?? "Advanced";
    const entries: [string, Parameter][] =
      "kind" in value
        ? [[section, value as Parameter]]
        : Object.entries(value).map(([k, p]) => [`${section}.${k}`, p]);
    for (const [path, param] of entries)
      if (param.available) {
        result[name] ??= [];
        result[name].push({ path: path as ParameterPath, param });
      }
  }
  return result;
}
