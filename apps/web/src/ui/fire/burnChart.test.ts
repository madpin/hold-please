/// <reference types="bun" />
import { expect, test } from "bun:test";
import { FIRE_PRESETS, type FireParams } from "@hold-please/scene";
import { sampleBurnCurve } from "../../audio/fireTimeline";
import {
  chartChunks,
  chartX,
  chartY,
  curvePoints,
  keyPosition,
  phaseMarks,
  placeLabels,
  sampleStep,
} from "./burnChart";

const mix = FIRE_PRESETS["fire/wood-hearth"];
const source = { seed: mix.seed, params: mix.layers[0].params as FireParams };

test("every plotted point and event matches the director sampler, even across chunks", () => {
  for (const [from, horizon, width] of [
    [3600, 7200, 394],
    [300, 5625, 312],
    [0, 750, 250],
  ]) {
    const expected = sampleBurnCurve(
      source,
      horizon / 3600,
      sampleStep(horizon),
      from,
    );
    const samples = [...chartChunks(source, from, horizon)].flat();
    expect(samples).toEqual(expected);
    expect(curvePoints(samples, from, horizon, width).split(" ")).toEqual(
      expected.map(
        (p) => `${chartX(p.t, from, horizon, width)},${chartY(p.burn)}`,
      ),
    );
  }
});

test("phase and event labels clear both neighbours and edges at phone and panel widths", () => {
  const params = {
    ...source.params,
    life: { ...source.params.life, start: "kindle" as const },
  };
  const samples = sampleBurnCurve({ ...source, params }, 2, 30, 0);
  const phases = phaseMarks(samples, params);
  expect([...new Set(phases.map((p) => p.label))]).toEqual([
    "Kindle",
    "Roar",
    "Embers",
  ]);
  for (const width of [240, 312, 396]) {
    expect(
      new Set(placeLabels(phases, 0, 7200, width).map((m) => m.label)),
    ).toEqual(new Set(["Kindle", "Roar", "Embers"]));
    for (const marks of [
      phases,
      samples.flatMap((s) => s.events.map((e) => ({ t: e.t, label: e.kind }))),
    ]) {
      const arranged = placeLabels(marks, 0, 7200, width);
      expect(arranged.length).toBeGreaterThan(1);
      expect(
        arranged.every(
          (p, i) =>
            p.x >= 28 &&
            p.x <= width - 28 &&
            (!i || p.x - arranged[i - 1].x >= 56),
        ),
      ).toBe(true);
    }
  }
});

test("slider keyboard steps, jumps and limits use absolute scene seconds", () => {
  const key = (k: string, v = 3600) => keyPosition(k, v, 3145, 3000, 7200);
  expect(key("ArrowLeft")).toBe(3570);
  expect(key("ArrowRight")).toBe(3630);
  expect(key("PageDown")).toBe(3000);
  expect(key("PageUp")).toBe(4200);
  expect(key("Home")).toBe(3145);
  expect(key("End")).toBe(10200);
  expect(key("ArrowLeft", 3001)).toBe(3000);
  expect(key("PageUp", 10000)).toBe(10200);
  expect(key("Tab")).toBeNull();
});
