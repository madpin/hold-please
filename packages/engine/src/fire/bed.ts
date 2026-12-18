// Filtered combustion noise.
// F3 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createBed(init: FireComponentInit) {
  return silentComponent(init.rate);
}
