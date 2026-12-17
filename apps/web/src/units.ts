// Display units for player controls.
import { formatParameterValue, type ParameterPath } from "@hold-please/scene";

export function quantity(
  value: number,
  unit: "min" | "s" | "strikes/min" | "%",
  digits?: number,
) {
  const number = digits === undefined ? String(value) : value.toFixed(digits);
  if (unit === "%") return `${Math.round(value * 100)}%`;
  if (unit === "strikes/min")
    return `${Number(number)} ${Number(number) === 1 ? "strike" : "strikes"}/min`;
  return `${number} ${unit}`;
}

export function sliderValue(path: ParameterPath, value: number, unit: string) {
  if (path === "thunder.rate") return quantity(value, "strikes/min", 2);
  if (
    path === "rain.intensity" ||
    path === "rain.distance" ||
    (unit && unit !== "weight")
  )
    return formatParameterValue(path, value);
  return quantity(value, "%");
}
