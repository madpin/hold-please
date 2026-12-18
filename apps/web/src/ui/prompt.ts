// Prompt preview state, parameter changes and service messages.
import { PARAMS, type ParameterPath, type Scene } from "@hold-please/scene";
import { ApiError, type GeneratedScene, type LlmStatus } from "../net/api";
import { sliderValue } from "../units";

export function changes(current: Scene, next: Scene) {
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
type Snapshot = { scene: Scene; preset: string };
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
