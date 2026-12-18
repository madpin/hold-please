// Session-only player chrome and gesture timing.
import { create } from "zustand";

export const chrome = create(() => ({ immersive: false }));
export function toggleChrome() {
  chrome.setState(({ immersive }) => ({ immersive: !immersive }));
}
export type Tap = { time: number; x: number; y: number };
export function doubleTap(first: Tap | null, next: Tap) {
  return (
    !!first &&
    next.time >= first.time &&
    next.time - first.time <= 320 &&
    Math.hypot(next.x - first.x, next.y - first.y) <= 24
  );
}
export const idleDelay = 2500;
export function chipIdle(elapsed: number) {
  return elapsed >= idleDelay;
}
