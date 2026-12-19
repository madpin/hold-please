// Prompt preview state, parameter changes and service messages.
import {
  type AnyScene,
  FIRE_PARAMS,
  PARAMS,
  type ParameterPath,
  type Scene,
  splitMix,
} from "@hold-please/scene";
import { ApiError, type GeneratedScene, type LlmStatus } from "../net/api";
import { sliderValue } from "../units";

const rainExamples = [
  "light rain on a tin roof at night, far thunder",
  "gentle drizzle in a forest at dawn",
  "heavy storm over a city, close lightning",
  "cosy rain on a tent, no thunder",
  "warm summer shower on a porch",
];

const fireExamples = [
  "slow oak fire in a stone hearth with rain on the window",
  "cosy wood stove in a cabin, door half open, wind in the chimney",
  "campfire at night with crickets and a far owl",
  "quiet gas fire in a modern flat, no crackle",
  "dying embers, I want to sleep in an hour",
];

export function promptExamples(fireOn: boolean, hasFire: boolean) {
  if (!fireOn) return rainExamples;
  return hasFire
    ? [...fireExamples, ...rainExamples]
    : [...rainExamples, ...fireExamples];
}

function rainChanges(current: Scene, next: Scene) {
  const rows = [];
  for (const [group, fields] of Object.entries(PARAMS)) {
    if ("kind" in fields) continue;
    for (const [key, param] of Object.entries(fields)) {
      const path = `${group}.${key}` as ParameterPath;
      const before = Reflect.get(current, group)[key];
      const after = Reflect.get(next, group)[key];
      if (before === after) continue;
      const format = (v: string | number | boolean) =>
        typeof v === "number"
          ? sliderValue(path, v, param.unit)
          : typeof v === "boolean"
            ? v
              ? "On"
              : "Off"
            : v;
      rows.push({
        path,
        label:
          group === "rain" || group === "thunder"
            ? `${group[0].toUpperCase()}${group.slice(1)} ${param.label.toLowerCase()}`
            : param.label,
        before: format(before),
        after: format(after),
      });
    }
  }
  return rows;
}
export function changes(current: AnyScene, next: AnyScene) {
  if (current.v === 1 && next.v === 1) return rainChanges(current, next);
  const a = splitMix(current);
  const b = splitMix(next);
  const rows = [];
  for (const kind of ["rain", "fire"] as const) {
    const before = a.layers[kind];
    const after = b.layers[kind];
    if (!!before !== !!after) {
      rows.push({
        path: kind,
        label: `${after ? "Adds" : "Removes"} ${kind} layer`,
        before: before ? "On" : "Off",
        after: after ? "On" : "Off",
      });
    } else if (before && after) {
      for (const key of ["gain", "mute", "solo"] as const) {
        if (before[key] === after[key]) continue;
        const format = (v: number | boolean) =>
          typeof v === "number" ? `${v} dB` : v ? "On" : "Off";
        rows.push({
          path: `${kind}.${key}`,
          label: `${kind === "fire" ? "Fire" : "Rain"} ${key}`,
          before: format(before[key]),
          after: format(after[key]),
        });
      }
    }
  }
  if (a.layers.fire && b.layers.fire) {
    for (const [group, fields] of Object.entries(FIRE_PARAMS)) {
      for (const [key, param] of Object.entries(fields)) {
        const before = Reflect.get(a.layers.fire.params, group)[key];
        const after = Reflect.get(b.layers.fire.params, group)[key];
        if (before === after) continue;
        const format = (v: string | number) => {
          if (typeof v === "string") return v;
          if (param.unit === "% MC") return `${Math.round(10 + v * 40)}% MC`;
          return param.unit
            ? `${Number(v.toFixed(2))} ${param.unit}`
            : `${Math.round(v * 100)}%`;
        };
        rows.push({
          path: `${group}.${key}`,
          label: `Fire: ${param.label.toLowerCase()}`,
          before: format(before),
          after: format(after),
        });
      }
    }
  }
  const bothRain = a.layers.rain && b.layers.rain;
  return [
    ...rows,
    ...rainChanges(a.base, b.base).filter(
      ({ path }) => bothRain || !/^(rain|surfaces|thunder)\./.test(path),
    ),
  ];
}

export function needsConnection(status: LlmStatus | null, error?: unknown) {
  return (
    !status ||
    status.source === "none" ||
    (error instanceof ApiError && error.status === 401)
  );
}
export function promptError(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 429: {
        if (error.code === "fallback_quota_exhausted")
          return "The shared free quota is used up for today; connect your own OpenRouter account to keep going";
        const s = error.retryAfterSec;
        return s
          ? `Too many prompts, try again in ${s < 60 ? `${s} sec` : `${Math.ceil(s / 60)} min`}`
          : "Too many prompts, try again shortly";
      }
      case 402:
        return "OpenRouter says the account is out of credit";
      case 422:
        return "The model gave an unusable scene, try rephrasing";
      case 400:
        return error.code === "invalid_request"
          ? "Describe your scene in 1–500 characters"
          : "Check your endpoint in Advanced";
      case 413:
        return "This request is too large, try a shorter description";
    }
  }
  return "Couldn't reach the scene service, try again";
}
type Snapshot = { scene: AnyScene; preset: string };
type State =
  | { kind: "idle" | "pending" }
  | { kind: "error"; error: unknown }
  | { kind: "preview"; result: GeneratedScene }
  | { kind: "applied"; previous: Snapshot };
type Action =
  | { type: "reset" | "send" | "undo" }
  | { type: "failed"; error: unknown }
  | { type: "received"; result: GeneratedScene }
  | { type: "apply"; previous: Snapshot };
export function promptReducer(state: State, action: Action): State {
  switch (action.type) {
    case "send":
      return { kind: "pending" };
    case "received":
      return state.kind === "pending"
        ? { kind: "preview", result: action.result }
        : state;
    case "failed":
      return state.kind === "pending"
        ? { kind: "error", error: action.error }
        : state;
    case "apply":
      return state.kind === "preview"
        ? { kind: "applied", previous: action.previous }
        : state;
    case "undo":
      return state.kind === "applied" ? { kind: "idle" } : state;
    case "reset":
      return { kind: "idle" };
  }
}
