// Gas combustion and ignition.
// F5 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createGas(init: FireComponentInit) {
  return silentComponent(init.rate);
}
