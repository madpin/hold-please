import { expect, test } from "bun:test";
import {
  indoorWindowLevel,
  responseErrors,
} from "../../../tools/environment-analysis";
import { DropBus } from "../src/drops/bus";
import { EnvironmentChannel } from "../src/environment";

test("listener transmission gains and lowpass corner responses", () => {
  for (const listener of ["open", "porch", "indoors", "car", "tent"] as const) {
    const errors = responseErrors(listener);
    expect(errors.rain).toBeLessThan(1);
    expect(errors.thunder).toBeLessThan(1);
  }
});

test("listeners apply floors, then multipliers, then power normalization, and open restores slider values", () => {
  const bus = new DropBus(48000, 1, 2);
  bus.configure({
    surfaces: { water: 0.1, plants: 0, asphalt: 0, metal: 0.2 },
  });
  for (const [listener, expected] of [
    ["porch", [0.1, 0, 0, 0, 0.2, 0, 0, 0.4, 0.4]],
    ["indoors", [0.03, 0, 0, 0.8, 0.24, 0, 0, 0, 0]],
    ["car", [0.1, 0, 0, 0.4, 0.3, 0, 0, 0, 0]],
    ["tent", [0.02, 0, 0, 0, 0.04, 1, 0, 0, 0]],
    ["open", [0.1, 0, 0, 0, 0.2, 0, 0, 0, 0]],
  ] as const) {
    bus.configure({ env: { listener } });
    bus.mix.update(1);
    for (let i = 0; i < expected.length; i++)
      expect(bus.mix.weights[i]).toBeCloseTo(expected[i], 9);
    expect(bus.mix.norm).toBeCloseTo(Math.max(1, Math.hypot(...expected)), 9);
  }
});

test("indoor window at slider zero contributes at least -40 dBFS", () => {
  expect(indoorWindowLevel()).toBeGreaterThanOrEqual(-40);
});

test("car roof adds a narrow 180 Hz mode", () => {
  const channel = new EnvironmentChannel(48000);
  channel.update("car", 1, 1);
  let sum = 0;
  for (let n = 0; n < 24000; n++) {
    const y = channel.rain(Math.sin((2 * Math.PI * 180 * n) / 48000));
    if (n >= 12000) sum += y * y;
  }
  expect(10 * Math.log10((2 * sum) / 12000)).toBeCloseTo(-7.078, 2);
});

test("listener changes fade the transmission and crack at fixed block boundaries", () => {
  const channel = new EnvironmentChannel(48000);
  const controlAlpha = 1 - Math.exp(-128 / (48000 * 0.08));
  const cutoffAlpha = 1 - Math.exp(-128 / (48000 * 0.3));
  channel.update("open", 1, 1);
  channel.update("indoors", controlAlpha, cutoffAlpha);
  expect(channel.crackGain).toBeCloseTo(1 - controlAlpha, 9);
  expect(channel.rain(1)).toBeGreaterThan(0.95);
  for (let block = 1; block < 375; block++) {
    channel.update("indoors", controlAlpha, cutoffAlpha);
    for (let i = 0; i < 128; i++) channel.rain(1);
  }
  expect(channel.rain(1)).toBeCloseTo(10 ** (-9 / 20), 4);
  expect(channel.crackGain).toBeLessThan(0.00001);
});
