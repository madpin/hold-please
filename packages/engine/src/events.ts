// Bounded visual event queue, retaining the most recent events on overflow.
import type { EngineEvent } from "./engine";

export class EventRing {
  private entries = Array.from(
    { length: 128 },
    (): EngineEvent => ({ type: "glassHit", frame: 0 }),
  );
  private read = 0;
  private write = 0;
  emit(type: EngineEvent["type"], frame: number) {
    const event = this.entries[this.write++ % this.entries.length];
    event.type = type;
    event.frame = frame;
    this.read = Math.max(this.read, this.write - this.entries.length);
  }
  drain(out: EngineEvent[]) {
    const count = this.write - this.read;
    while (this.read < this.write)
      out.push({ ...this.entries[this.read++ % this.entries.length] });
    return count;
  }
}
