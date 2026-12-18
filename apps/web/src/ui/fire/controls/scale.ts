// Display scales for fireplace sliders.
import {
  fireDiameter,
  formatParameterValue,
  moistureContentPercent,
  type Parameter,
} from "@hold-please/scene";

type Range = Extract<Parameter, { kind: "number" }>;
export function toPosition(path: string, value: number, range: Range) {
  const v = Math.max(range.min, Math.min(range.max, value));
  return path === "fire.distance"
    ? Math.log(v / range.min) / Math.log(range.max / range.min)
    : (v - range.min) / (range.max - range.min);
}
export function fromPosition(path: string, position: number, range: Range) {
  const p = Math.max(0, Math.min(1, position));
  if (path === "fire.distance") return range.min * (range.max / range.min) ** p;
  const value = range.min + p * (range.max - range.min);
  return range.integer || range.unit === "min"
    ? Math.round(value)
    : Number(value.toFixed(5));
}
export function valueText(path: string, value: number, range: Range) {
  if (path === "rain.intensity") return formatParameterValue(path, value);
  if (path === "fire.size") return `${fireDiameter(value).toFixed(2)} m`;
  if (path === "fuel.moisture")
    return `${Math.round(moistureContentPercent(value))}% MC`;
  if (range.unit) return `${Number(value.toFixed(2))} ${range.unit}`;
  if (range.min === 0 && range.max === 1) return `${Math.round(value * 100)}%`;
  return String(Number(value.toFixed(2)));
}
