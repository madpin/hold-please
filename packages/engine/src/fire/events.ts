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
    const i = this.write++ & 255;
    this.frames[i] = frame;
    this.kinds[i] = KINDS.indexOf(kind);
    this.pans[i] = Math.max(-1, Math.min(1, x));
    this.amps[i] = Math.max(0, Math.min(1, amp));
    this.read = Math.max(this.read, this.write - 256);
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
