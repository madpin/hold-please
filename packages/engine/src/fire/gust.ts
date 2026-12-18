// Block-interpolated wind envelope for the fire bed.
// F3 supplies flame flutter and drift.
import { Gate } from "./gate";
import type { FireComponent, FireComponentInit } from "./registry";
import { BLOCK } from "./trims";
export function createGust(init: FireComponentInit): FireComponent {
  const gate = new Gate(init.rate);
  let last = 1;
  return {
    gate,
    block() {
      gate.target = 1;
    },
    render(drive) {
      const next = 1 + 0.25 * (drive.windGust - 0.5);
      const increment = (next - last) / BLOCK;
      for (let i = 0; i < BLOCK; i++)
        drive.gust[i] = 1 + (last + increment * (i + 1) - 1) * gate.gain[i];
      last = next;
    },
  };
}
