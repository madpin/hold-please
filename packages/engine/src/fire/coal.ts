// Coal rumble and glassy ticks.
// F5 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createCoal(init: FireComponentInit) {
  return silentComponent(init.rate);
}
