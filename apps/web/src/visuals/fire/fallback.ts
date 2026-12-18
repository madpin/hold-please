// No-WebGL2, failed-pass and context-loss path: the stage behind the canvas shows a flat CSS colour from the fire palette.
import type { RGB } from "./types";

const shown = new WeakMap<HTMLCanvasElement, string>();
export function fallback(canvas: HTMLCanvasElement, color: RGB) {
  const layer = canvas.parentElement;
  if (layer) {
    if (!shown.has(canvas)) shown.set(canvas, layer.style.background);
    layer.style.background = `rgb(${color.map((v) => Math.round(v * 255)).join(" ")})`;
  }
  // visibility keeps the canvas laid out, so its size is still measurable when the scene recovers.
  canvas.style.visibility = "hidden";
}
/** Reveals the canvas again once a frame draws. */
export function recover(canvas: HTMLCanvasElement) {
  const background = shown.get(canvas);
  if (background === undefined) return;
  shown.delete(canvas);
  canvas.style.visibility = "";
  if (canvas.parentElement) canvas.parentElement.style.background = background;
}
