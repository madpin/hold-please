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
    /** Decay clock: t = t0 + (age - 0.01) / dur; a merge may stretch dur at constant t. */
    t0: number;
    dur: number;
    bolt?: ReturnType<typeof makeBolt>;
  }[] = [];
  current?: ReturnType<typeof makeBolt>;
  get channel() {
    return this.current?.main;
  }
  /** Onset times of the flashes still kept, for tests and diagnostics. */
  get onsets() {
    return this.events.map((e) => e.onset);
  }
  /**
   * Schedule a flash. WCAG 2.3.1 allows three flashes per second, so a flash that
   * arrives within 1/3 s of one that is still visible is merged into it instead of
   * being dropped, and the sound is never affected. Before its peak the target takes
   * the stronger strength (plus a small boost, never above 1) and one more stroke;
   * after the peak its brightness must not step, so only the decay is stretched
   * 20 % at constant brightness. Merging never adds a luminance step or raises the
   * peak above the single-flash cap. Returns what happened.
   */
  add(
    at: number,
    strength: number,
    now: number,
    shape?: StrikeShape,
  ): "added" | "merged" | "dropped" {
    const onset = Math.max(at, now);
    this.events = this.events.filter((e) => e.onset > now - 1);
    if (!Number.isFinite(at) || !Number.isFinite(strength) || at < now - 0.41)
      return "dropped";
    const s = clamp(strength);
    let near: (typeof this.events)[number] | undefined;
    let gap = 1 / 3 + 1e-8;
    let recent = false;
    for (const e of this.events) {
      const d = Math.min(Math.abs(e.at - at), Math.abs(e.onset - onset));
      if (d >= 1 / 3 + 1e-8) continue;
      if (!this.visible(e, now)) recent = true;
      else if (d < gap) {
        near = e;
        gap = d;
      }
    }
    // A flash that already ended still holds its 1/3 s onset slot: never add another.
    if (!near && recent) return "dropped";
    const strokes = Math.max(1, shape?.strokes ?? 1);
    const bolt =
      shape && shape.distM < 8000
        ? makeBolt(shape.bearing, shape.flashSeed)
        : undefined;
    if (near) {
      near.bolt ??= bolt;
      if (now - near.at < 0.01) {
        near.strength = clamp(
          Math.max(near.strength, s) + 0.15 * Math.min(near.strength, s),
        );
        near.strokes = Math.min(7, Math.max(near.strokes, strokes) + 1);
        near.dur = 0.15 + 0.25 * near.strength;
      } else {
        const t = clamp(near.t0 + (now - near.at - 0.01) / near.dur);
        near.dur = Math.min(0.6, near.dur * 1.2);
        near.t0 = t - (now - near.at - 0.01) / near.dur;
      }
      return "merged";
    }
    this.events.push({
      at,
      onset,
      strength: s,
      strokes,
      t0: 0,
      dur: 0.15 + 0.25 * s,
      bolt,
    });
    return "added";
  }
  private visible(e: (typeof this.events)[number], now: number) {
    return e.at + 0.01 + (1 - e.t0) * e.dur > now;
  }
  value(now: number, reduced: boolean) {
    let peak = 0;
    this.current = undefined;
    for (const e of this.events) {
      const age = now - e.at;
      if (age < 0) continue;
      const t = clamp(e.t0 + (age - 0.01) / e.dur);
      if (age >= 0.01 && t >= 1) continue;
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
