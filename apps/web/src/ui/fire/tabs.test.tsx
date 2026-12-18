/// <reference types="bun" />
import { beforeAll, expect, mock, test } from "bun:test";
import {
  FIRE_PARAMS,
  type FireParams,
  FOLEY_TOGGLE_LEVEL,
} from "@hold-please/scene";
import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultFireLayer } from "../../state/layers";
import { player } from "../../state/store";
import { isParamVisible, tabOf } from "../groups";
import { fireTabList } from "../tabs";

const tabs = ["Foley", "Look", "Sound", "Stove", "Life"] as const;
type Tab = (typeof tabs)[number];
const panels = {} as Record<Tab, ComponentType>;

beforeAll(async () => {
  mock.module("../../audio/worklet?worker&url", () => ({
    default: "worklet.js",
  }));
  const location = Object.getOwnPropertyDescriptor(globalThis, "location");
  if (!location)
    Object.defineProperty(globalThis, "location", {
      value: new URL("http://localhost"),
      configurable: true,
    });
  try {
    for (const tab of tabs) panels[tab] = (await import(`./${tab}Tab`)).default;
  } finally {
    if (!location) Reflect.deleteProperty(globalThis, "location");
  }
});

function render(tab: Tab, fire: FireParams, advanced = true, enabled = true) {
  // React's server renderer reads Zustand's initial snapshot. Restore it
  // synchronously and avoid notifying subscribers or writing browser prefs.
  const snapshot = player.getInitialState();
  const { layers, prefs, capabilities } = snapshot;
  try {
    snapshot.capabilities = { ...capabilities, fire: enabled };
    snapshot.layers = {
      ...layers,
      fire: { ...defaultFireLayer(), params: fire },
    };
    snapshot.prefs = { ...prefs, advanced: { fire: advanced } };
    return renderToStaticMarkup(createElement(panels[tab]));
  } finally {
    Object.assign(snapshot, { layers, prefs, capabilities });
  }
}

test.each([...FIRE_PARAMS.fire.housing.values])(
  "Advanced controls follow the registry in a %s",
  (housing) => {
    const fire = defaultFireLayer().params;
    fire.fire.housing = housing;
    // A wood/electric blend exercises both the wood controls and the LED tint.
    fire.fuel.electric = 0.3;
    fire.foley = { ...FOLEY_TOGGLE_LEVEL };
    const ctx = { rainLayerPresent: true };
    for (const tab of tabs) {
      const html = render(tab, fire);
      for (const [group, params] of Object.entries(FIRE_PARAMS)) {
        if (tabOf(group) !== tab) continue;
        for (const [key, param] of Object.entries(params)) {
          const path = `${group}.${key}`;
          const visible = isParamVisible(path, fire, ctx);
          expect(html.includes(`data-param="${path}"`)).toBe(visible);
          if (visible && param.kind === "number")
            expect(html).toContain(`aria-label="${param.label}"`);
        }
      }
    }
  },
);

test("Stove navigation follows metal housing and disclosure", () => {
  const fire = defaultFireLayer().params;
  for (const housing of FIRE_PARAMS.fire.housing.values) {
    fire.fire.housing = housing;
    for (const advanced of [true, false]) {
      const shown = fireTabList(fire, false, advanced).some(
        (t) => t.id === "Stove",
      );
      const expected =
        housing === "stove" ||
        (advanced && ["chiminea", "forge", "sauna"].includes(housing));
      expect(shown).toBe(expected);
      expect(render("Stove", fire, advanced) !== "").toBe(expected);
    }
  }
});

test("Foley level sliders follow disclosure and toggle state", () => {
  const fire = defaultFireLayer().params;
  expect(render("Foley", fire)).not.toContain('role="slider"');
  fire.foley.clock = FOLEY_TOGGLE_LEVEL.clock;
  expect(render("Foley", fire)).toContain('aria-label="Clock"');
  expect(render("Foley", fire, false)).not.toContain('role="slider"');
});

test("Simple controls follow the current fuel and flag", () => {
  const fire = defaultFireLayer().params;
  fire.fuel.electric = 1;
  expect(render("Look", fire, false)).toContain('data-param="look.tint"');
  expect(render("Sound", fire)).not.toContain('data-param="burn.crackle"');
  expect(render("Look", fire, false)).not.toContain('data-param="look.smoke"');
  for (const tab of tabs) expect(render(tab, fire, true, false)).toBe("");
});
