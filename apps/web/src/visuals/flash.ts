// Scheduled lightning envelopes and midpoint-displaced channels.
import { clamp } from "./params";

export interface StrikeShape {
  bearing: number;
  distM: number;
  strokes: number;
  flashSeed: number;
}

function bolt({ bearing, flashSeed }: StrikeShape) {
  const x = new Float32Array(17);
  let seed = flashSeed;
  x[0] = 0.5 + 0.4 * bearing;
  x[16] = x[0] - 0.08;
  for (let step = 16; step >= 2; step /= 2) {
    for (let i = 0; i < 16; i += step) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      x[i + step / 2] =
        (x[i] + x[i + step]) / 2 + (seed / 2 ** 32 - 0.5) * step * 0.012;
    }
  }
  return x;
}

export class Flashes {
  private events: {
    at: number;
    onset: number;
    strength: number;
    strokes: number;
    channel?: Float32Array;
  }[] = [];
  channel?: Float32Array;
  add(at: number, strength: number, now: number, shape?: StrikeShape) {
    const onset = Math.max(at, now);
    this.events = this.events.filter((e) => e.onset > now - 1);
    if (
      !Number.isFinite(at) ||
      !Number.isFinite(strength) ||
      at < now - 0.41 ||
      this.events.some(
        (e) =>
          Math.min(Math.abs(e.at - at), Math.abs(e.onset - onset)) <
          1 / 3 + 1e-8,
      )
    )
      return;
    this.events.push({
      at,
      onset,
      strength: clamp(strength),
      strokes: Math.max(1, shape?.strokes ?? 1),
      channel: shape && shape.distM < 8000 ? bolt(shape) : undefined,
    });
  }
  value(now: number, reduced: boolean) {
    let peak = 0;
    this.channel = undefined;
    for (const e of this.events) {
      const age = now - e.at;
      if (age < 0 || age > 0.41) continue;
      const t = clamp((age - 0.01) / (0.15 + 0.25 * e.strength));
      const cycles = e.strokes - 1;
      // Modulate the decay rate so secondary strokes form shoulders without new peaks.
      const progress = cycles
        ? t -
          (0.85 * Math.sin(2 * Math.PI * cycles * t)) / (2 * Math.PI * cycles)
        : t;
      const value =
        e.strength * (age < 0.01 ? age / 0.01 : (1 - progress) ** 2);
      if (value > peak) {
        peak = value;
        this.channel = reduced ? undefined : e.channel;
      }
    }
    return peak * (reduced ? 0.3 : 1);
  }
}
