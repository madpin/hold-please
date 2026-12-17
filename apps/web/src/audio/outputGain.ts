// Volume taper and click-free master automation.
import { sleep } from "./sleep";
export const gainFor = (volume: number) =>
  volume <= 0 ? 0 : 10 ** (3 * (Math.min(1, volume) - 1));
export const volumeFor = (gain: number) =>
  gain <= 0 ? 0 : Math.max(0, Math.min(1, 1 + Math.log10(gain) / 3));
export function hold(param: AudioParam, now: number) {
  if (typeof param.cancelAndHoldAtTime === "function")
    param.cancelAndHoldAtTime(now);
  else {
    const level = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(level, now);
  }
}
export function automate(
  param: AudioParam,
  now: number,
  start: number,
  p: { volume: number; muted: boolean; sleepMin: number; fadeSec: number },
  attack: number,
) {
  const { end, fadeStart, factor } = sleep(start, now, p.sleepMin, p.fadeSec);
  const level = p.muted ? 0 : gainFor(p.volume);
  hold(param, now);
  const settle = Math.max(now, Math.min(end, now + attack));
  param.linearRampToValueAtTime(
    level *
      Math.min(factor, sleep(start, settle, p.sleepMin, p.fadeSec).factor),
    settle,
  );
  if (Number.isFinite(end)) {
    if (fadeStart > settle) param.setValueAtTime(level, fadeStart);
    param.linearRampToValueAtTime(0, Math.max(now, end));
  }
}
