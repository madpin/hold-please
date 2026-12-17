// Scheduled lightning envelopes in visual clock seconds.
import { clamp } from "./params";
export class Flashes {
  private events: { at: number; strength: number }[] = [];
  add(at: number, strength: number, now: number) {
    this.events = this.events.filter((e) => e.at > now - 1);
    if (
      !Number.isFinite(at) ||
      !Number.isFinite(strength) ||
      this.events.some((e) => Math.abs(e.at - at) < 1 / 3 + 1e-8)
    )
      return;
    this.events.push({ at, strength: clamp(strength) });
  }
  value(now: number, reduced: boolean) {
    let value = 0;
    for (const { at, strength } of this.events) {
      const age = now - at,
        decay = 0.15 + 0.25 * strength;
      if (age >= 0)
        value = Math.max(
          value,
          strength *
            (age < 0.01 ? age / 0.01 : clamp(1 - (age - 0.01) / decay) ** 2),
        );
    }
    return value * (reduced ? 0.3 : 1);
  }
}
