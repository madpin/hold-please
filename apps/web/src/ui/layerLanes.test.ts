import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { defaultFireLayer, type Layers, UNITY } from "../state/layers";
import {
  canRemove,
  fireLit,
  gainText,
  lanes,
  MS_TARGET_PX,
  missingLayer,
  muteNotice,
} from "./layerLanes";

const fire = defaultFireLayer();
const meta = (over = {}) => ({ ...UNITY, ...over });
const byType = (layers: Layers, editing: "rain" | "fire" = "rain") =>
  Object.fromEntries(lanes(layers, editing).map((l) => [l.type, l]));

describe("layer strip states (section 6)", () => {
  test("rain only: rain lane plus an Add fire lane", () => {
    const layers = { rain: UNITY, fire: null };
    const [rain] = lanes(layers, "rain");
    expect(rain.label).toBe("Rain layer, 0 dB, editing");
    expect(lanes(layers, "fire")).toHaveLength(1);
    expect(missingLayer(layers)).toBe("fire");
    expect(canRemove(layers)).toBe(false);
  });
  test("fire only: fire lane plus an Add rain lane", () => {
    const layers = { rain: null, fire };
    const [lane] = lanes(layers, "rain");
    expect(lane.label).toBe("Fire layer, 0 dB, editing");
    expect(missingLayer(layers)).toBe("rain");
    expect(canRemove(layers)).toBe(false);
  });
  test("both: fire first, one lane edited, no add lane", () => {
    const layers = { rain: meta({ gain: -5 }), fire };
    const list = lanes(layers, "rain");
    expect(list.map((l) => l.type)).toEqual(["fire", "rain"]);
    expect(list.map((l) => l.editing)).toEqual([false, true]);
    expect(list[1].label).toBe("Rain layer, −5 dB, editing");
    expect(list[0].label).toBe("Fire layer, 0 dB");
    expect(missingLayer(layers)).toBeNull();
    expect(canRemove(layers)).toBe(true);
  });
  test("muted: gain text says muted", () => {
    const { fire: lane } = byType({
      rain: UNITY,
      fire: { ...fire, mute: true },
    });
    expect(lane.muted).toBe(true);
    expect(lane.status).toBe("muted");
    expect(lane.label).toBe("Fire layer, muted");
    expect(muteNotice("fire", true)).toBe("Fire muted");
    expect(muteNotice("fire", false)).toBe("Fire on");
  });
  test("soloed: the other lane is silenced with a description", () => {
    const lanesNow = byType({ rain: meta({ solo: true }), fire }, "rain");
    expect(lanesNow.rain.label).toBe("Rain layer, 0 dB, solo, editing");
    expect(lanesNow.fire.silenced).toBe(true);
    expect(lanesNow.fire.status).toBe("silenced");
    expect(lanesNow.fire.description).toBe("Silenced because rain is soloed");
  });
  test("both soloed: neither is silenced", () => {
    const l = byType({
      rain: meta({ solo: true }),
      fire: { ...fire, solo: true },
    });
    expect(l.rain.silenced || l.fire.silenced).toBe(false);
  });
  test("gain text uses a true minus and rounds", () => {
    expect(gainText(-4.4)).toBe("−4 dB");
    expect(gainText(6)).toBe("6 dB");
    expect(gainText(0)).toBe("0 dB");
  });
});

describe("fireLit", () => {
  test("lit only while the fire is audible", () => {
    expect(fireLit({ rain: UNITY, fire })).toBe(true);
    expect(fireLit({ rain: UNITY, fire: null })).toBe(false);
    expect(fireLit({ rain: UNITY, fire: { ...fire, mute: true } })).toBe(false);
    expect(fireLit({ rain: meta({ solo: true }), fire })).toBe(false);
    expect(
      fireLit({ rain: meta({ solo: true }), fire: { ...fire, solo: true } }),
    ).toBe(true);
  });
});

describe("M/S hit area", () => {
  test("the .ms button is at least 44x44 and a lane never gets narrower than its targets plus name", () => {
    const css = readFileSync(
      new URL("./LayerStrip.module.css", import.meta.url),
      "utf8",
    );
    const rule = /\.ms\.ms \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(MS_TARGET_PX).toBeGreaterThanOrEqual(44);
    expect(rule).toContain(`width: ${MS_TARGET_PX}px`);
    expect(rule).toContain(`height: ${MS_TARGET_PX}px`);
    expect(css).toContain("minmax(140px, 1fr)");
  });
});
