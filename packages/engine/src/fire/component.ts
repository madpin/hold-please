// Closed component used by the registered synthesis placeholders.
import { Gate } from "./gate";
import type { FireComponent } from "./registry";
export function silentComponent(rate: number): FireComponent {
  return { gate: new Gate(rate), block() {}, render() {} };
}
