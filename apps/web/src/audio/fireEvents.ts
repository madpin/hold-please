// Typed emitter carrying worklet fire events, stamped with audio-clock time, to the picture.
import type { FireEngineEvent } from "@hold-please/engine";
import type { TimedFireEvent } from "../visuals/fire/events";
import { frameTime } from "./timing";

export type FireEventListener = (events: readonly TimedFireEvent[]) => void;

const listeners = new Set<FireEventListener>();
const restartListeners = new Set<() => void>();

// Called when the worklet builds a new engine (seek, quality change, scene restart): its frames start at 0.
export function restartFireEvents() {
  for (const listener of restartListeners) listener();
}

export function subscribeFireEvents(listener: FireEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Feeds a fire scene (`FireScene.event`) from the bus; returns the unsubscribe.
export function connectFireScene(scene: {
  event(e: TimedFireEvent, at: number): void;
  restart?(): void;
}): () => void {
  const stop = subscribeFireEvents((events) => {
    for (const e of events) scene.event(e, e.at);
  });
  const restart = () => scene.restart?.();
  restartListeners.add(restart);
  return () => {
    stop();
    restartListeners.delete(restart);
  };
}

// `origin` is the worklet's currentTime at engine frame 0, as in the "ready" message.
export function publishFireEvents(
  events: readonly FireEngineEvent[],
  origin: number,
  rate: number,
): readonly TimedFireEvent[] {
  if (!events.length) return [];
  const timed = events.map((e) => ({
    ...e,
    at: frameTime(origin, e.frame, rate),
  }));
  for (const listener of listeners) listener(timed);
  return timed;
}
