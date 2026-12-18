// Room and fire tending sounds.
// F7 provides the synthesis model.
import { silentComponent } from "../component";
import type { FireComponentInit } from "../registry";
export function createFoley(init: FireComponentInit) {
  return silentComponent(init.rate);
}
