import { describe, expect, test } from "bun:test";
import { MixSchema } from "@hold-please/scene";
import { defaultFireLayer, type Layers, UNITY } from "../state/layers";
import { groups } from "./groups";
import {
  editedLayer,
  effectiveTab,
  FIRE_TAB_DEFS,
  layerOfTab,
  RAIN_TABS,
  tabsFor,
} from "./tabs";

const fire = defaultFireLayer();
const withHousing = (housing: string) => {
  const [layer] = MixSchema.parse({
    v: 2,
    layers: [{ type: "fire", params: { fire: { housing } } }],
  }).layers;
  if (layer?.type !== "fire") throw new Error("fire");
  return layer;
};
const ids = (tabs: { id: string }[]) => tabs.map((t) => t.id);
const ctx = (layers: Layers, over = {}) => ({
  fire: true,
  layers,
  editing: "fire" as const,
  advanced: false,
  ...over,
});

describe("tabsFor", () => {
  test("flag off lists exactly the rain-only tabs", () => {
    const today = Object.keys(groups());
    if (!today.includes("Advanced")) today.push("Advanced");
    const both = { rain: UNITY, fire };
    expect(ids(tabsFor(ctx(both, { fire: false })))).toEqual(today);
    expect(tabsFor(ctx(both, { fire: false }))).toBe(RAIN_TABS);
  });
  test("flag on without a fire layer keeps the rain tabs", () => {
    expect(tabsFor(ctx({ rain: UNITY, fire: null }))).toBe(RAIN_TABS);
  });
  test("editing rain in a mix shows the rain tabs", () => {
    expect(tabsFor(ctx({ rain: UNITY, fire }, { editing: "rain" }))).toBe(
      RAIN_TABS,
    );
  });
  test("hearth shows seven fire tabs plus Advanced, no Stove", () => {
    const list = ids(
      tabsFor(ctx({ rain: UNITY, fire: withHousing("hearth") })),
    );
    expect(list).toEqual([
      "Fire",
      "Fuel",
      "Sound",
      "Room",
      "Life",
      "Foley",
      "Look",
      "Advanced",
    ]);
  });
  test("stove shows the Stove tab in Simple view", () => {
    const list = ids(tabsFor(ctx({ rain: null, fire: withHousing("stove") })));
    expect(list).toContain("Stove");
    expect(list.filter((t) => t !== "Advanced")).toHaveLength(8);
  });
  test("forge shows Stove only in Advanced view", () => {
    const layers = { rain: null, fire: withHousing("forge") };
    expect(ids(tabsFor(ctx(layers)))).not.toContain("Stove");
    expect(ids(tabsFor(ctx(layers, { advanced: true })))).toContain("Stove");
  });
  test("a fire-only mix asked for rain tabs shows the fire tabs", () => {
    const list = tabsFor(ctx({ rain: null, fire }, { editing: "rain" }));
    expect(list[0]).toBe(FIRE_TAB_DEFS.Fire);
  });
  test("every fire tab is a lazy panel", () => {
    for (const def of Object.values(FIRE_TAB_DEFS)) {
      expect(def.layer).toBe("fire");
      expect(def.Content).toBeDefined();
    }
  });
});

describe("tab helpers", () => {
  test("editedLayer falls back to the present layer", () => {
    expect(editedLayer({ rain: UNITY, fire: null }, "fire")).toBe("rain");
    expect(editedLayer({ rain: null, fire }, "rain")).toBe("fire");
    expect(editedLayer({ rain: UNITY, fire }, "fire")).toBe("fire");
  });
  test("effectiveTab keeps a listed tab, else takes the first", () => {
    expect(effectiveTab("Thunder", RAIN_TABS)).toBe("Thunder");
    expect(effectiveTab("Fuel", RAIN_TABS)).toBe(RAIN_TABS[0].id);
  });
  test("layerOfTab", () => {
    expect(layerOfTab("Fuel")).toBe("fire");
    expect(layerOfTab("Rain")).toBe("rain");
    expect(layerOfTab("Advanced")).toBeNull();
  });
});
