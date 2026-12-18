// Chimney draft and flue modes.
// F6 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createFlue(init: FireComponentInit) {
  return silentComponent(init.rate);
}
