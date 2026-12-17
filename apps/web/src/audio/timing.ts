// Audio frame timestamps and deterministic visual event coordinates.
export const frameTime = (origin: number, frame: number, rate: number) =>
  origin + frame / rate;
export const sortEvents = <T extends { frame: number }>(events: T[]) =>
  events.sort((a, b) => a.frame - b.frame);
function unit(frame: number, salt: number) {
  let n = Math.imul(frame ^ salt, 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
export function bead(frame: number, pan?: number) {
  return {
    x: pan === undefined ? 0.04 + 0.92 * unit(frame, 17) : (pan + 1) / 2,
    size: 0.12 + 0.74 * unit(frame, 311) ** 2,
  };
}
