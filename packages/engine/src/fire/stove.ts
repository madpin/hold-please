// Stove cavity and iron ticks.
// F6 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createStove(init: FireComponentInit) {
  return silentComponent(init.rate);
}
