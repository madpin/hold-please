// No-WebGL2 and context-loss path: a flat CSS colour from the fire palette.
import type { RGB } from "./types";
export function fallback(canvas: HTMLCanvasElement, color: RGB) {
  canvas.style.backgroundColor = `rgb(${color.map((v) => Math.round(v * 255)).join(" ")})`;
}
