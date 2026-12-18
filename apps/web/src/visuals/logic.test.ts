// DOM-free checks for visual controls, timing and adaptation.
/// <reference types="bun" />
import { expect, test } from "bun:test";
import { createDefaultScene, PRESETS } from "@hold-please/scene";
import { backdropCss } from "./backdrop";
import { Flashes } from "./flash";
import {
  compositions,
  daylight,
  defaults,
  dropUnit,
  fromScene,
  normalize,
  palette,
  safeArea,
  twilight,
} from "./params";
import { visualClock } from "./VisualClock";

test("flash envelope, scheduled spacing and motion preference", () => {
  const f = new Flashes();
  for (const t of [0, 0.12, 0.34, 0.5, 0.68, 0.99]) f.add(t, 1, 0);
  expect(f.onsets).toEqual([0, 0.34, 0.68]);
  expect(f.value(0.005, false)).toBeCloseTo(0.5);
  expect(f.value(0.01, true)).toBeCloseTo(0.3);
  expect(f.value(0.13, false)).toBeLessThan(0.75);
  expect(f.value(0.35, false)).toBeCloseTo(1);
  expect(f.value(0.69, false)).toBeCloseTo(1);
  expect(f.value(1, false)).toBeLessThan(0.1);
  expect(f.value(1.2, false)).toBe(0);
});
test("palette interpolates and wraps at midnight", () => {
  expect(palette(24)).toEqual(palette(0));
  expect(palette(-2)).toEqual(palette(22));
  expect(palette(2)[0]).toBeCloseTo((palette(0)[0] + palette(4)[0]) / 2);
});
test("normalized scene controls respect scene bounds", () => {
  expect(
    normalize({ intensity: 12, windDirection: -3, blur: NaN, timeOfDay: 28 }),
  ).toEqual({ ...defaults, intensity: 1, windDirection: -1, timeOfDay: 24 });
});
test("visual clock reads its source on demand and subtracts latency", () => {
  let t = 1;
  const clock = visualClock(() => t, 0.1);
  expect(clock()).toBe(0.9);
  t++;
  expect(clock()).toBe(1.9);
  expect(visualClock()()).toBeCloseTo(performance.now() / 1000, 1);
});

test("daylight fades through sunrise and sunset and repeats daily", () => {
  expect(daylight(2)).toBe(0);
  expect(daylight(7)).toBe(0.5);
  expect(daylight(12)).toBe(1);
  expect(daylight(18)).toBe(0.5);
  expect(daylight(-2)).toBe(daylight(22));
  expect(daylight(31)).toBe(daylight(7));
});

test("twilight grades sunrise and sunset independently across midnight", () => {
  expect(twilight(6)).toBe(-1);
  expect(twilight(-6)).toBe(1);
  expect(twilight(30)).toBe(-1);
  expect(Math.abs(twilight(12))).toBe(0);
  expect(twilight(19.5)).toBe(0.5);
});

test("bursts, duplicate and reordered lightning respect neighboring onsets", () => {
  const flashes = new Flashes();
  for (const t of [2, 1.3, 1.3, 1.65, 1.5, 1.98, 2.01, 2.32, 2.34])
    flashes.add(t, 1, 1);
  for (const t of [1.3, 1.65, 2, 2.34])
    expect(flashes.value(t + 0.01, false)).toBeCloseTo(1);
  for (const t of [1.5, 1.98, 2.32])
    expect(flashes.value(t + 0.01, false)).toBeLessThan(0.5);
});
test("multi-stroke decay shoulders never reverse or exceed the rise slope", () => {
  for (const strokes of [1, 2, 3, 7]) {
    const f = new Flashes();
    f.add(0, 1, 0, { strokes, bearing: 0, distM: 2500, flashSeed: 12 });
    let last = 0;
    for (let ms = 1; ms <= 420; ms++) {
      const v = f.value(ms / 1000, false);
      expect(Math.abs(v - last)).toBeLessThanOrEqual(0.1000001);
      if (ms > 10) expect(v).toBeLessThanOrEqual(last);
      last = v;
    }
    f.value(0.01, false);
    expect(f.channel?.length).toBe(17);
    expect(f.value(0.01, true)).toBeCloseTo(0.3);
    expect(f.channel).toBeUndefined();
  }
});

test("late delivery cannot squeeze two visible onsets into a preview burst", () => {
  const f = new Flashes();
  f.add(1, 1, 1.2);
  f.add(1.34, 1, 1.21);
  expect(f.value(1.35, false)).toBeLessThan(0.05);
});

test("bolt geometry repeats by seed and cuts off at eight kilometers", () => {
  const channel = (distM: number, flashSeed: number, bearing: number) => {
    const f = new Flashes();
    f.add(0, 1, 0, { distM, flashSeed, bearing, strokes: 2 });
    f.value(0.01, false);
    return f.channel;
  };
  expect(channel(7999, 1, 0)).toEqual(channel(7999, 1, 0));
  expect(channel(7999, 1, 0)).not.toEqual(channel(7999, 2, 0));
  expect(channel(7999, 1, -1)?.[0]).toBeCloseTo(0.1);
  expect(channel(8000, 1, 0)).toBeUndefined();
});

test("preset glass and lighting follow the scene", () => {
  const drizzle = fromScene(PRESETS["drizzle-leaves"]);
  const downpour = fromScene(PRESETS["tent-downpour"]);
  const city = fromScene(PRESETS["city-street-night"]);
  const distant = fromScene(PRESETS["distant-thunderstorm"]);
  expect(downpour.mass).toBeGreaterThan(drizzle.mass);
  expect(city.city).toBeGreaterThan(distant.city);
  expect(distant.cloud).toBeGreaterThan(city.cloud);
});

test("every preset picks its own composition; shelters keep none open-air", () => {
  const weights = (id: keyof typeof PRESETS) => compositions(PRESETS[id]);
  const only = (key: string) => ({
    storm: 0,
    forest: 0,
    meadow: 0,
    roof: 0,
    street: 0,
    [key]: 1,
  });
  expect(weights("forest-after-rain")).toEqual(only("forest"));
  expect(weights("drizzle-leaves")).toEqual(only("meadow"));
  expect(weights("distant-thunderstorm")).toEqual(only("storm"));
  expect(weights("tin-roof-night")).toEqual(only("roof"));
  expect(weights("city-street-night")).toEqual(only("street"));
  expect(compositions(createDefaultScene())).toEqual(only("street"));
  for (const id of [
    "window-storm",
    "car-rain",
    "tent-downpour",
    "porch-summer-storm",
  ] as const)
    expect(Object.values(compositions(PRESETS[id])).every((w) => w === 0)).toBe(
      true,
    );
  const storm = PRESETS["distant-thunderstorm"];
  const between = compositions({
    ...storm,
    rain: { ...storm.rain, distance: 0.6 },
  });
  expect(between.storm).toBeGreaterThan(0);
  expect(between.storm).toBeLessThan(1);
  const sum = Object.values(between).reduce((a, b) => a + b, 0);
  expect(sum).toBeCloseTo(1, 6);
  const crowded = compositions({
    ...createDefaultScene(),
    env: { ...createDefaultScene().env, space: "field" },
    surfaces: { ...createDefaultScene().surfaces, plants: 1 },
    rain: { ...createDefaultScene().rain, distance: 0.6, closeness: 1 },
  });
  expect(Object.values(crowded).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
});

test("drop scale follows the short side and ignores pixel density", () => {
  expect(dropUnit(1440, 900)).toBe(1);
  expect(dropUnit(900, 1440)).toBeCloseTo(0.625, 6);
  expect(dropUnit(390, 844)).toBe(0.5);
  expect(dropUnit(390 * 3, 844 * 3)).toBe(dropUnit(390, 844));
  expect(dropUnit(0, 0)).toBe(0.5);
});
test("safe area leaves the panel side or the sheet out of the frame", () => {
  expect(safeArea(1440, 900, true).safeX).toBeCloseTo(992 / 1440);
  expect(safeArea(1440, 900, true).safeY).toBe(1);
  expect(safeArea(390, 844, true)).toEqual({ safeX: 1, safeY: 0.65 });
  expect(safeArea(800, 600, true).safeX).toBe(0.5);
  expect(safeArea(1440, 900, false)).toEqual({ safeX: 1, safeY: 1 });
  expect(safeArea(0, 0, true)).toEqual({ safeX: 1, safeY: 1 });
  expect(normalize({ safeX: 2, safeY: -1 })).toMatchObject({
    safeX: 1,
    safeY: 0,
  });
});
test("every preset has a CSS frame and custom scenes fall back", () => {
  for (const id of Object.keys(PRESETS))
    expect(backdropCss(id)).toContain("gradient");
  expect(backdropCss("custom")).toBeUndefined();
});
