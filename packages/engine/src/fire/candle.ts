// Candle flutter.
// F5 provides the synthesis model.
import { silentComponent } from "./component";
import type { FireComponentInit } from "./registry";
export function createCandle(init: FireComponentInit) {
  return silentComponent(init.rate);
}
