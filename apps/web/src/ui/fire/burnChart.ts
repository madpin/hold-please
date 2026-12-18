import type { FireParams } from "@hold-please/scene";
import { type BurnSample, sampleBurnCurve } from "../../audio/fireTimeline";

export type Source = { seed: number; params: FireParams };
export type Phase = "Kindle" | "Roar" | "Steady" | "Burn-down" | "Embers";
export type Mark = { t: number; label: string };
export const chartTop = 34;
export const chartBase = 95;

export function horizonFor({ life }: FireParams) {
  return life.mode === "sleep" ? Math.min(28800, life.sleepMin * 75) : 7200;
}

export function sampleStep(horizon: number) {
  return Math.max(5, Math.ceil(horizon / 240 / 5) * 5);
}

// Yield between director chunks so timer changes and pointer events remain responsive.
export function* chartChunks(source: Source, from: number, horizon: number) {
  const step = sampleStep(horizon);
  const count = Math.floor(horizon / step) + 1;
  const batch = Math.max(1, Math.floor(300 / step));
  for (let i = 0; i < count; i += batch) {
    const n = Math.min(batch, count - i);
    // Half a step beyond the final sample keeps inclusive floating-point ends stable.
    yield sampleBurnCurve(
      source,
      ((n - 0.5) * step) / 3600,
      step,
      from + i * step,
    );
  }
}

export function chartX(
  t: number,
  from: number,
  horizon: number,
  width: number,
) {
  return 10 + ((t - from) / horizon) * (width - 20);
}

export const chartY = (burn: number) =>
  chartBase - burn * (chartBase - chartTop);

export function curvePoints(
  samples: BurnSample[],
  from: number,
  horizon: number,
  width: number,
) {
  return samples
    .map(({ t, burn }) =>
      [chartX(t, from, horizon, width), chartY(burn)].join(","),
    )
    .join(" ");
}

export function phaseAt(
  { life, fire, fuel }: FireParams,
  t: number,
  burn: number,
): Phase {
  if (life.mode === "sleep") return burn < 0.15 ? "Embers" : "Burn-down";
  if (life.mode === "steady") return "Steady";
  const period = life.arcMin * 60;
  if (life.start === "kindle" && t <= 30 + 75 * (fire.size + fuel.moisture))
    return "Kindle";
  const offset =
    life.start === "burning" ? 0.4 : life.start === "embers" ? 0.9 : 0;
  const phase = (t / period + offset) % 1;
  if (phase < 0.28) return "Roar";
  if (phase < 0.7) return "Steady";
  return phase < 0.9 ? "Burn-down" : "Embers";
}

export function phaseMarks(samples: BurnSample[], params: FireParams) {
  const marks: Mark[] = [];
  let previous: Phase | undefined;
  for (const { t, burn } of samples) {
    const label = phaseAt(params, t, burn);
    if (previous !== label && label !== "Steady" && label !== "Burn-down")
      marks.push({ t, label });
    previous = label;
  }
  return marks;
}

// Each label owns a 56 px box, including its padding. Give distinct phases first choice.
export function placeLabels(
  marks: Mark[],
  from: number,
  horizon: number,
  width: number,
) {
  const placed: (Mark & { x: number })[] = [];
  const represented = new Set<string>();
  function place(mark: Mark) {
    const x = Math.max(
      29,
      Math.min(width - 29, chartX(mark.t, from, horizon, width)),
    );
    if (placed.some((other) => Math.abs(x - other.x) < 56)) return;
    placed.push({ ...mark, x });
    represented.add(mark.label);
  }
  for (const mark of marks) {
    if (!represented.has(mark.label)) place(mark);
  }
  for (const mark of marks) place(mark);
  return placed.sort((a, b) => a.t - b.t);
}

export function keyPosition(
  key: string,
  value: number,
  now: number,
  from: number,
  horizon: number,
) {
  const step = sampleStep(horizon);
  const values: Record<string, number> = {
    ArrowRight: value + step,
    ArrowLeft: value - step,
    PageUp: value + 600,
    PageDown: value - 600,
    Home: now,
    End: from + horizon,
  };
  if (!Object.hasOwn(values, key)) return null;
  return Math.min(from + horizon, Math.max(from, values[key]));
}

export function duration(sec: number) {
  const minutes = Math.round(Math.abs(sec) / 60);
  if (!minutes && sec) return `${Math.round(Math.abs(sec))} s`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}
