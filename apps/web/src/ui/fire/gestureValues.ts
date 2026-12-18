// Fire picture gesture and keyboard mappings.
import { FIRE_PARAMS } from "@hold-please/scene";
import { valueText } from "./controls/scale";

export type FireAdjustment = {
  path: "fire.distance" | "fire.size";
  value: number;
};
export type FireView = { distance: number; size: number };
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
const distance = (value: number): FireAdjustment => ({
  path: "fire.distance",
  value: clamp(value, 0.3, 30),
});
const size = (value: number): FireAdjustment => ({
  path: "fire.size",
  value: clamp(value, 0, 1),
});

export function dragDistance(start: number, dy: number, pictureHeight: number) {
  return distance(
    Math.abs(dy) < 0.5
      ? start
      : start * 100 ** (-dy / (0.6 * Math.max(1, pictureHeight))),
  );
}

export function pinchSize(start: number, scale: number) {
  return size(start + Math.log(Math.max(Number.EPSILON, scale)) / Math.log(30));
}

export function wheelSize(start: number, deltaPixels: number) {
  return size(start - deltaPixels * 0.0015);
}

export function keyAdjustment(
  key: string,
  shift: boolean,
  view: FireView,
): FireAdjustment | null {
  switch (key) {
    case "ArrowUp":
      return distance(view.distance * 1.1);
    case "ArrowDown":
      return distance(view.distance / 1.1);
    case "PageUp":
      return distance(view.distance * 1.5);
    case "PageDown":
      return distance(view.distance / 1.5);
    case "Home":
      return distance(0.3);
    case "End":
      return distance(30);
    case "+":
    case "=":
      return size(view.size + (shift ? 0.1 : 0.02));
    case "-":
    case "_":
      return size(view.size - (shift ? 0.1 : 0.02));
    default:
      return null;
  }
}

export function adjustmentText({ path, value }: FireAdjustment) {
  const param =
    path === "fire.distance"
      ? FIRE_PARAMS.fire.distance
      : FIRE_PARAMS.fire.size;
  return `${param.label} ${valueText(path, value, param)}`;
}
