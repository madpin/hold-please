// Electric fan, relay, and simulated crackle.
// F5 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createElectric(init: FireComponentInit) {
  return silentComponent(init.rate);
}
