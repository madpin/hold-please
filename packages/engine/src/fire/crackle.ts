// Wood crackle candidate and voice scheduler.
// F4 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createCrackle(init: FireComponentInit) {
  return silentComponent(init.rate);
}
