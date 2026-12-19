// Fire events sampled in audio-clock time. EngineHost's visual clock subtracts output latency.
import type { FireEngineEvent } from "@hold-please/engine";
import { particleBirths } from "./particles";

export type FireVisualEvent = FireEngineEvent;
export interface TimedFireEvent extends FireVisualEvent {
  at: number;
}

export const FIRE_LIGHT_CAP = 0.15;
const lightFloor = -0.01;
const lightWindow = 0.28;
const historyLimit = 256;
const longHistoryLimit = 16;
// Backstop for a restart the bus did not announce: engine frames restart at 0, so a drop of
// more than 4096 frames (about 85 ms at 48 kHz, far above any out-of-order insert) starts a new epoch.
const restartGuard = 4096;
const sparkLifetime = 3.3;
const lifetime: Record<FireVisualEvent["kind"], number> = {
  tick: sparkLifetime,
  pop: sparkLifetime,
  sizzle: 0.56,
  thump: sparkLifetime,
  collapse: sparkLifetime,
  flare: sparkLifetime,
  gust: 0.56,
  log: sparkLifetime,
  poker: sparkLifetime,
  ignite: sparkLifetime,
  relay: 0.16,
};

function response(event: FireVisualEvent) {
  const amp = Math.max(0, Math.min(1, event.amp));
  const jitter =
    0.94 +
    0.06 *
      ((Math.imul(event.frame ^ (event.frame >>> 16), 0x9e3779b1) >>> 0) /
        2 ** 32);
  const [strength, hold] = {
    tick: [0.018, 0.08],
    pop: [0.32, 0.28],
    sizzle: [-0.025, 0.12],
    thump: [0.11, 0.2],
    collapse: [0.29, 0.28],
    flare: [0.31, 0.28],
    gust: [0.13, 0.22],
    log: [0.13, 0.22],
    poker: [0.25, 0.28],
    ignite: [0.35, 0.28],
    relay: [0, 0],
  }[event.kind];
  return { strength: strength * amp * jitter, hold };
}

export function eventResponse(event: TimedFireEvent): {
  sparks: ReturnType<typeof particleBirths>;
  strength: number;
  hold: number;
} {
  return { sparks: particleBirths(event), ...response(event) };
}

function shape(event: TimedFireEvent, time: number) {
  const age = time - event.at;
  const { kind, amp, x } = event;
  const onset = Math.min(1, age / 0.08);
  const impulse = onset * Math.max(0, 1 - age / 0.56) ** 2 * amp;
  const shift = kind === "thump" || kind === "collapse";
  const stir = kind === "log" || kind === "poker";
  return {
    flame: shift
      ? (kind === "collapse" ? 1 : 0.45) *
        amp *
        onset *
        (0.34 * Math.exp(-((age - 0.37) ** 2) / 0.025) -
          0.65 * Math.exp(-age * 12)) *
        Math.min(1, (sparkLifetime - age) / 0.08)
      : kind === "sizzle"
        ? -0.06 * impulse
        : 0,
    lean: kind === "flare" || kind === "gust" ? x * impulse : 0,
    steam: kind === "sizzle" ? impulse : 0,
    logShift:
      shift || stir
        ? (x || (event.frame % 2 ? 0.35 : -0.35)) *
          amp *
          Math.sin(Math.PI * Math.min(1, age / 0.4))
        : 0,
  };
}

function mergedLight(time: number, events: readonly TimedFireEvent[]) {
  const start = time - lightWindow;
  const edges: { at: number; delta: number; tick: boolean }[] = [];
  for (const event of events) {
    if (event.at <= start - lightWindow) continue;
    const { strength, hold } = response(event);
    const end = event.at + hold;
    if (!strength || end <= start || event.at >= time) continue;
    const tick = event.kind === "tick";
    edges.push({ at: Math.max(start, event.at), delta: strength, tick });
    edges.push({ at: Math.min(time, end), delta: -strength, tick });
  }
  edges.sort((a, b) => a.at - b.at);
  let input = 0;
  let ticks = 0;
  let area = 0;
  let previous = start;
  for (const { at, delta, tick } of edges) {
    const mixed = input + 0.025 * -Math.expm1(-Math.max(0, ticks) / 0.025);
    const cap = mixed < 0 ? -lightFloor : FIRE_LIGHT_CAP;
    area +=
      (at - previous) *
      Math.sign(mixed) *
      cap *
      -Math.expm1(-Math.abs(mixed) / cap);
    if (tick) ticks += delta;
    else input += delta;
    previous = at;
  }
  // Averaging bounds slew to .16/.28 per second. A 9.9-point rise and fall
  // needs >1/3 s, so even overlapping event classes share the same flash budget.
  return area / lightWindow;
}

const compare = (a: TimedFireEvent, b: TimedFireEvent) =>
  a.at - b.at ||
  a.frame - b.frame ||
  (a.kind < b.kind ? -1 : Number(a.kind !== b.kind));

export function createEvents(latencyOffset = 0) {
  const offset = Number.isNaN(latencyOffset)
    ? 0
    : Math.max(-0.05, Math.min(0.15, latencyOffset));
  const recent: TimedFireEvent[] = [];
  const collapses: TimedFireEvent[] = [];
  const keys = new Map<string, TimedFireEvent>();
  let highestFrame = -Infinity;
  const key = (event: FireVisualEvent) => `${event.kind}/${event.frame}`;
  function sample(time: number): readonly TimedFireEvent[] {
    return [...recent, ...collapses]
      .filter((e) => e.at <= time && time < e.at + lifetime[e.kind])
      .sort(compare);
  }
  return {
    // A new engine numbers frames from 0 again: forget the old keys, let accepted sparks finish.
    restart() {
      keys.clear();
      highestFrame = -Infinity;
    },
    event(event: FireVisualEvent, at: number) {
      if (highestFrame - event.frame > restartGuard) {
        keys.clear();
        highestFrame = event.frame;
      }
      highestFrame = Math.max(highestFrame, event.frame);
      const id = key(event);
      if (keys.has(id)) return;
      const timed = { ...event, at: at + offset };
      keys.set(id, timed);
      const history = event.kind === "collapse" ? collapses : recent;
      const limit = event.kind === "collapse" ? longHistoryLimit : historyLimit;
      history.push(timed);
      history.sort(compare);
      if (history.length > limit) {
        const oldest = history.shift();
        if (oldest && keys.get(key(oldest)) === oldest)
          keys.delete(key(oldest));
      }
    },
    sample,
    light(time: number, reducedMotion = false, current = sample(time)) {
      return reducedMotion ? 0 : mergedLight(time, current);
    },
  };
}

export function eventMotion(time: number, events: readonly TimedFireEvent[]) {
  let flame = 1;
  let lean = 0;
  let steam = 0;
  let logShift = 0;
  for (const event of events) {
    const effect = shape(event, time);
    flame *= 1 + effect.flame;
    lean += effect.lean;
    steam += effect.steam;
    logShift += effect.logShift;
  }
  return {
    flame,
    lean: Math.tanh(lean),
    steam: Math.tanh(steam),
    logShift: Math.tanh(logShift),
  };
}
