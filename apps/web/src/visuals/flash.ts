// Scheduled lightning envelopes and midpoint-displaced channels.
import { makeBolt } from "./bolt";
import { clamp } from "./params";

export interface StrikeShape {
  bearing: number;
  distM: number;
  strokes: number;
  flashSeed: number;
}

export class Flashes {
  private events: {
    at: number;
    onset: number;
    strength: number;
    strokes: number;
    bolt?: ReturnType<typeof makeBolt>;
  }[] = [];
  current?: ReturnType<typeof makeBolt>;
  get channel() {
    return this.current?.main;
  }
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
      bolt:
        shape && shape.distM < 8000
          ? makeBolt(shape.bearing, shape.flashSeed)
          : undefined,
    });
  }
  value(now: number, reduced: boolean) {
    let peak = 0;
    this.current = undefined;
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
        this.current = reduced ? undefined : e.bolt;
      }
    }
    return peak * (reduced ? 0.3 : 1);
  }
}
