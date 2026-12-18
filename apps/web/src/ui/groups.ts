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
type Control = { path: ParameterPath; param: Parameter };

// A group may hold a parameter named `kind` (`room.kind`), so test its type.
function isParameter(value: object): value is Parameter {
  return typeof (value as { kind?: unknown }).kind === "string";
}

function entries(table: Table): [string, Parameter][] {
  return Object.entries(table).flatMap(([section, value]) =>
    isParameter(value)
      ? [[section, value] as [string, Parameter]]
      : Object.entries(value).map(
          ([k, p]) => [`${section}.${k}`, p] as [string, Parameter],
        ),
  );
}

export function groups(table: Table = PARAMS) {
  const result: Record<string, Control[]> = {};
  for (const [path, param] of entries(table))
    if (param.available) {
      const name = layout[path.split(".")[0]] ?? "Advanced";
      result[name] ??= [];
      result[name].push({ path: path as ParameterPath, param });
    }
  return result;
}

export function tabOf(path: string) {
  return layout[path.split(".")[0]] ?? "Advanced";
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

export function visibleFireParams(
  fire: FireParams,
  ctx: GateContext,
  { advanced = true }: { advanced?: boolean } = {},
) {
  return groupedFire(fire, ctx).flatMap(([, controls]) =>
    controls.filter(({ path }) => advanced || isParamSimple(path)),
  );
}

function groupedFire(fire: FireParams, ctx: GateContext) {
  const tabs = groups(FIRE_PARAMS);
  return FIRE_TABS.map(
    (tab) =>
      [
        tab,
        (tabs[tab] ?? []).filter(({ path }) => isParamVisible(path, fire, ctx)),
      ] as const,
  );
}

// Tabs with at least one visible parameter, in display order; the Advanced
// toggle works inside a tab, so a tab is listed even if only advanced params show.
export function fireTabs(fire: FireParams, ctx: GateContext): FireTab[] {
  return groupedFire(fire, ctx)
    .filter(([, controls]) => controls.length > 0)
    .map(([tab]) => tab);
}

export function fireTabControls(
  tab: FireTab,
  fire: FireParams,
  ctx: GateContext,
  { advanced = true }: { advanced?: boolean } = {},
) {
  const [, controls] = groupedFire(fire, ctx).find(([t]) => t === tab) ?? [
    tab,
    [],
  ];
  return controls.filter(({ path }) => advanced || isParamSimple(path));
}
