// Wind-driven flame modulation.
// F3 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createGust(init: FireComponentInit) {
  return silentComponent(init.rate);
}
