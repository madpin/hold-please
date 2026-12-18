// Scene controls grouped into tabs by parameter path, and the fire UI gating rules (3.6).
import {
  FIRE_PARAMS,
  type FireParams,
  isParamApplicable,
  PARAMS,
  type Parameter,
  type ParameterPath,
  woodFraction,
} from "@hold-please/scene";

export { woodFraction };

const layout: Record<string, string> = {
  rain: "Rain",
  surfaces: "Surfaces",
  thunder: "Thunder",
  wind: "Wind",
  env: "Environment",
  director: "Director",
  fire: "Fire",
  fuel: "Fuel",
  burn: "Sound",
  flue: "Sound",
  stove: "Stove",
  room: "Room",
  life: "Life",
  foley: "Foley",
  look: "Look",
};
export const FIRE_TABS = [
  "Fire",
  "Fuel",
  "Sound",
  "Stove",
  "Room",
  "Life",
  "Foley",
  "Look",
] as const;
export type FireTab = (typeof FIRE_TABS)[number];

type Table = Record<string, Parameter | Record<string, Parameter>>;
type Control = { path: string; param: Parameter };

// A group may hold a parameter named `kind` (`room.kind`), so test its type.
function isParameter(value: object): value is Parameter {
  return typeof (value as { kind?: unknown }).kind === "string";
}

function entries(table: Table) {
  const out: [string, Parameter][] = [];
  for (const [section, value] of Object.entries(table)) {
    if (isParameter(value)) {
      out.push([section, value]);
      continue;
    }
    for (const [key, param] of Object.entries(value))
      out.push([`${section}.${key}`, param]);
  }
  return out;
}

export function tabOf(path: string) {
  return layout[path.split(".")[0]] ?? "Advanced";
}

export function groups(table: Table = PARAMS) {
  const result: Record<string, { path: ParameterPath; param: Parameter }[]> =
    {};
  for (const [path, param] of entries(table))
    if (param.available) {
      const name = tabOf(path);
      result[name] ??= [];
      result[name].push({ path: path as ParameterPath, param });
    }
  return result;
}

const fireParams = new Map(entries(FIRE_PARAMS));
const sceneParams = new Map(entries(PARAMS));

export type GateContext = { rainLayerPresent: boolean };

export function isParamSimple(path: string) {
  return (fireParams.get(path) ?? sceneParams.get(path))?.level === "simple";
}

// Shown when available and applicable to the housing, fuel and layers; values stay in the scene.
export function isParamVisible(
  path: string,
  fire: FireParams,
  ctx: GateContext,
) {
  const param = fireParams.get(path);
  if (!param?.available) return false;
  // Only the stove housing reads the door (3.1).
  if (path === "stove.door" && fire.fire.housing !== "stove") return false;
  return isParamApplicable(path, fire, { hasRain: ctx.rainLayerPresent });
}

const fireLayout = groups(FIRE_PARAMS);

export function fireTabControls(
  tab: FireTab,
  fire: FireParams,
  ctx: GateContext,
  { advanced = true }: { advanced?: boolean } = {},
) {
  const shown = ({ path }: Control) =>
    isParamVisible(path, fire, ctx) && (advanced || isParamSimple(path));
  return (fireLayout[tab] ?? []).filter(shown);
}

export function visibleFireParams(
  fire: FireParams,
  ctx: GateContext,
  { advanced = true }: { advanced?: boolean } = {},
) {
  const shown: Control[] = [];
  for (const tab of FIRE_TABS)
    shown.push(...fireTabControls(tab, fire, ctx, { advanced }));
  return shown;
}

// Tabs with at least one visible parameter, in display order; the Advanced
// toggle works inside a tab, so a tab is listed even if only advanced params show.
export function fireTabs(fire: FireParams, ctx: GateContext): FireTab[] {
  return FIRE_TABS.filter((tab) => fireTabControls(tab, fire, ctx).length > 0);
}
