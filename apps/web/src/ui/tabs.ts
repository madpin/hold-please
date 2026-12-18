// Tab registry for GlassPanel: rain tabs from the parameter groups, fire tabs as lazy panels.
import type { FireParams } from "@hold-please/scene";
import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import { create } from "zustand";
import type { LayerKind, Layers } from "../state/layers";
import { FIRE_TABS, type FireTab, fireTabs, groups } from "./groups";

export type TabLayer = LayerKind | "shared";
export type TabDef = {
  id: string;
  layer: TabLayer;
  label: string;
  Content?: LazyExoticComponent<ComponentType>;
};
export type TabContext = {
  fire: boolean;
  layers: Layers;
  editing: LayerKind;
  advanced: boolean;
};

// Rain controls by tab, exactly as the rain-only panel lists them.
export const rainControls = groups();
rainControls.Advanced ??= [];

const SHARED = new Set(["Advanced"]);

export const RAIN_TABS: TabDef[] = Object.keys(rainControls).map((id) => ({
  id,
  layer: SHARED.has(id) ? "shared" : "rain",
  label: id,
}));

export const FIRE_TAB_DEFS: Record<FireTab, TabDef> = {
  Fire: fireTab(
    "Fire",
    lazy(() => import("./fire/FireTab")),
  ),
  Fuel: fireTab(
    "Fuel",
    lazy(() => import("./fire/FuelTab")),
  ),
  Sound: fireTab(
    "Sound",
    lazy(() => import("./fire/SoundTab")),
  ),
  Stove: fireTab(
    "Stove",
    lazy(() => import("./fire/StoveTab")),
  ),
  Room: fireTab(
    "Room",
    lazy(() => import("./fire/RoomTab")),
  ),
  Life: fireTab(
    "Life",
    lazy(() => import("./fire/LifeTab")),
  ),
  Foley: fireTab(
    "Foley",
    lazy(() => import("./fire/FoleyTab")),
  ),
  Look: fireTab(
    "Look",
    lazy(() => import("./fire/LookTab")),
  ),
};

function fireTab(
  id: FireTab,
  Content: LazyExoticComponent<ComponentType>,
): TabDef {
  return { id, layer: "fire", label: id, Content };
}

const STOVE_SIMPLE = new Set(["stove"]);

export function fireTabList(
  fire: FireParams,
  rain: boolean,
  advanced: boolean,
) {
  return fireTabs(fire, { rainLayerPresent: rain })
    .filter(
      (tab) =>
        tab !== "Stove" || advanced || STOVE_SIMPLE.has(fire.fire.housing),
    )
    .map((tab) => FIRE_TAB_DEFS[tab]);
}

// The layer whose tabs are shown: the requested one if present, else the other.
export function editedLayer(layers: Layers, editing: LayerKind): LayerKind {
  if (layers[editing]) return editing;
  return editing === "rain" ? "fire" : "rain";
}

// Flag off (or no fire layer to edit) gives exactly the rain-only tab list.
export function tabsFor(ctx: TabContext): TabDef[] {
  const fire = ctx.fire ? ctx.layers.fire : null;
  if (!fire) return RAIN_TABS;
  const shared = RAIN_TABS.filter((tab) => tab.layer === "shared");
  if (editedLayer(ctx.layers, ctx.editing) === "rain") return RAIN_TABS;
  return [
    ...fireTabList(fire.params, ctx.layers.rain !== null, ctx.advanced),
    ...shared,
  ];
}

export function layerOfTab(tab: string): LayerKind | null {
  if ((FIRE_TABS as readonly string[]).includes(tab)) return "fire";
  return RAIN_TABS.some((t) => t.id === tab && t.layer === "rain")
    ? "rain"
    : null;
}

// Session-only: which layer is being edited and its last used tab.
export const editing = create(() => ({
  layer: "rain" as LayerKind,
  last: { rain: "Rain", fire: "Fire" } as Record<LayerKind, string>,
}));

export function selectLayer(layer: LayerKind, tabs: TabDef[]) {
  const last = editing.getState().last[layer];
  editing.setState({ layer });
  return tabs.some((t) => t.id === last) ? last : tabs[0]?.id;
}

export function rememberTab(tab: string) {
  const layer = layerOfTab(tab);
  if (!layer) return;
  editing.setState((s) => ({ layer, last: { ...s.last, [layer]: tab } }));
}

// The tab to render: the stored one when it is listed, else the first.
export function effectiveTab(tab: string, tabs: TabDef[]) {
  return tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id ?? tab);
}
