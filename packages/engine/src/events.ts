// Bounded visual event queue, retaining the most recent events on overflow.
import type { EngineEvent } from "./engine";

export class EventRing {
  private entries = Array.from({ length: 128 }, () => ({
    type: "glassHit" as EngineEvent["type"],
    frame: 0,
    pan: undefined as number | undefined,
  }));
  private read = 0;
  private write = 0;
  emit(type: EngineEvent["type"], frame: number, pan?: number) {
    const event = this.entries[this.write++ % this.entries.length];
    event.type = type;
    event.frame = frame;
    event.pan = pan;
    this.read = Math.max(this.read, this.write - this.entries.length);
  }
  drain(out: EngineEvent[], before = Infinity) {
    const start = this.read;
    while (this.read < this.write) {
      const event = this.entries[this.read % this.entries.length];
      if (event.frame >= before) break;
      this.read++;
      const item = { type: event.type, frame: event.frame } as EngineEvent;
      if (item.type === "glassHit" && event.pan !== undefined) {
        item.pan = event.pan;
        item.x = (event.pan + 1) / 2;
      }
      out.push(item);
    }
    return this.read - start;
  }
}
