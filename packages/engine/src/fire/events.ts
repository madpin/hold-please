// Sample-timed fire events for the visual renderer.
const KINDS = [
  "tick",
  "pop",
  "thump",
  "sizzle",
  "flare",
  "gust",
  "log",
  "poker",
  "ignite",
  "collapse",
  "relay",
] as const;
export type FireEngineEvent = {
  frame: number;
  kind: (typeof KINDS)[number];
  x: number;
  amp: number;
};
export class FireEventRing {
  private readonly frames = new Float64Array(256);
  private readonly kinds = new Uint8Array(256);
  private readonly pans = new Float64Array(256);
  private readonly amps = new Float64Array(256);
  private read = 0;
  private write = 0;
  emit(kind: FireEngineEvent["kind"], frame: number, x: number, amp: number) {
    // Different components can emit in reverse sample order inside a quantum.
    if (this.write - this.read === 256) {
      if (frame < this.frames[this.read & 255]) return;
      this.read++;
    }
    let slot = this.write++;
    while (slot > this.read && this.frames[(slot - 1) & 255] > frame) {
      const src = (slot - 1) & 255,
        dst = slot & 255;
      this.frames[dst] = this.frames[src];
      this.kinds[dst] = this.kinds[src];
      this.pans[dst] = this.pans[src];
      this.amps[dst] = this.amps[src];
      slot--;
    }
    const i = slot & 255;
    this.frames[i] = frame;
    this.kinds[i] = KINDS.indexOf(kind);
    this.pans[i] = Math.max(-1, Math.min(1, x));
    this.amps[i] = Math.max(0, Math.min(1, amp));
  }
  drain(out: FireEngineEvent[], before = Infinity) {
    const start = this.read;
    while (this.read < this.write) {
      const i = this.read & 255;
      if (this.frames[i] >= before) break;
      out.push({
        kind: KINDS[this.kinds[i]],
        frame: this.frames[i],
        x: this.pans[i],
        amp: this.amps[i],
      });
      this.read++;
    }
    return this.read - start;
  }
}
