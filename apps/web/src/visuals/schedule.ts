// Bridge from sample-clock lightning events to the visual scheduler.
import type { EngineEvent } from "@hold-please/engine";
import { frameTime } from "../audio/timing";
import type { RainGlass } from "./renderer";

export function scheduleFlash(
  renderer: Pick<RainGlass, "flash"> | null,
  event: Extract<EngineEvent, { type: "lightning" }>,
  origin: number,
  rate: number,
) {
  renderer?.flash(
    event.energy * Math.max(0, 1 - event.distM / 40000),
    frameTime(origin, event.frame, rate),
    event,
  );
}
