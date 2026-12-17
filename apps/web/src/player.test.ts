// DOM-free tests for player persistence, controls and audio synchronization.
/// <reference types="bun" />
import { expect, test } from "bun:test";
import { createDefaultScene, PARAMS } from "@hold-please/scene";
import { tierFor } from "./audio/benchmark";
import { gainFor, volumeFor } from "./audio/outputGain";
import { sleep } from "./audio/sleep";
import { bead, frameTime, sortEvents } from "./audio/timing";
import { restorePrefs, restoreScene, save } from "./state/persist";
import { groups } from "./ui/groups";

test("storage validates envelopes and scenes and tolerates disabled storage", () => {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
  const scene = createDefaultScene(15);
  scene.name = "Test scene";
  save("scene", { scene, preset: "window-storm" }, storage);
  expect(restoreScene(storage)).toEqual({ scene, preset: "window-storm" });
  for (const raw of [
    "{",
    '{"v":2,"data":{}}',
    JSON.stringify({
      v: 1,
      data: { scene: { ...scene, rain: { intensity: -5 } } },
    }),
  ]) {
    map.set("hp.v1.scene", raw);
    expect(restoreScene(storage).scene.name).toBe("Rain");
  }
  const throws = () => {
    throw Error("Storage disabled");
  };
  const denied = { getItem: throws, setItem: throws };
  expect(() => save("prefs", {}, denied)).not.toThrow();
  expect(restoreScene(denied).preset).toBe("");
  const defaults = restorePrefs(true, denied);
  expect(defaults.visuals).toBe("calm");
  save("prefs", { ...defaults, volume: 2 }, storage);
  expect(restorePrefs(true, storage)).toEqual(defaults);
  save("prefs", { ...defaults, volume: 0.3 }, storage);
  expect(restorePrefs(false, storage).volume).toBe(0.3);
});
test("groups contain only available leaves and react to new capabilities", () => {
  expect(groups().Rain.map((c) => c.path)).toContain("rain.intensity");
  const g = groups({
    wind: { speed: { ...PARAMS.wind.speed, available: true } },
    env: { space: { ...PARAMS.env.space, available: false } },
    surfaces: { metal: { ...PARAMS.surfaces.metal, available: true } },
  });
  expect(Object.keys(g)).toEqual(["Wind", "Surfaces"]);
  expect(g.Wind[0].path).toBe("wind.speed");
  expect(g.Surfaces[0].path).toBe("surfaces.metal");
});
test("volume taper is increasing and reversible", () => {
  expect(gainFor(0)).toBe(0);
  expect(gainFor(1)).toBe(1);
  for (let i = 1; i <= 100; i++) {
    expect(gainFor(i / 100)).toBeGreaterThan(gainFor((i - 1) / 100));
    expect(volumeFor(gainFor(i / 100))).toBeCloseTo(i / 100, 8);
  }
});
test("sleep clamps duration and fades to the audio deadline", () => {
  expect(sleep(20, 0, 0, 30).remaining).toBe(Infinity);
  expect(sleep(20, 305, 1, 30)).toEqual({
    end: 320,
    remaining: 15,
    fadeStart: 290,
    factor: 0.5,
  });
  expect(sleep(0, 400, 5, 1)).toEqual({
    end: 300,
    remaining: 0,
    fadeStart: 295,
    factor: 0,
  });
  expect(sleep(0, 0, 999, 999).fadeStart).toBe(480 * 60 - 120);
});
test("frames use the render origin and batches sort stably", () => {
  expect(frameTime(1.25, 24000, 48000)).toBe(1.75);
  const a = { type: "glassHit", frame: 4 },
    b = { type: "glassHit", frame: 8 },
    c = { type: "lightning", frame: 2 },
    d = { type: "lightning", frame: 4 };
  expect(sortEvents([a, b, c, d])).toEqual([c, a, d, b]);
  for (let f = 0; f < 1e5; f += 128) {
    const hit = bead(f);
    expect(hit).toEqual(bead(f));
    expect(hit.x).toBeWithin(0.04, 0.96);
    expect(hit.size).toBeWithin(0.12, 0.86);
  }
  expect(bead(42, -0.5).x).toBe(0.25);
});
test("benchmark switches tiers at four and eight times real time", () => {
  expect([3.999, 4, 7.999, 8].map(tierFor)).toEqual([0, 1, 1, 2]);
});
