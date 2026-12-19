import { expect, test } from "bun:test";
import { FIRE_PRESETS } from "@hold-please/scene";
import { defaultFireLayer, type Layers, UNITY } from "../../state/layers";
import {
  EMBER_CURVES,
  type PlayerFireInput,
  playerFire,
  playerQuality,
} from "./playerStage";
import { stageSelection } from "./registry";

const fireLayer = { ...defaultFireLayer(), ...UNITY };
const prefs: PlayerFireInput["prefs"] = {
  quality: "Auto",
  visuals: "full",
  dim: false,
};
const rainParams = { intensity: 0.4 };
const clock = () => 0;
const input = (
  layers: Layers,
  over: Partial<PlayerFireInput["prefs"]> = {},
  on = true,
) => ({
  fireAvailable: on,
  layers,
  prefs: { ...prefs, ...over },
  seed: 7,
  clock,
  rain: rainParams,
});

test("no fire layer or flag off leaves the rain stage alone", () => {
  expect(playerFire(input({ rain: UNITY, fire: null }))).toBeNull();
  expect(
    playerFire(input({ rain: UNITY, fire: fireLayer }, {}, false)),
  ).toBeNull();
});

test("fire only has no rain prop", () => {
  const out = playerFire(input({ rain: null, fire: fireLayer }));
  expect(out).not.toBeNull();
  expect(out?.rain).toBeUndefined();
  expect(out?.fire.params).toBe(fireLayer.params);
  expect(out?.fire.curves).toBeUndefined();
  expect(out?.fire.seed).toBe(7);
  expect(out?.fire.clock).toBe(clock);
  expect(out?.fire.quality).toBe("auto");
  expect(out?.fire.dim).toBe(0);
  expect(out?.fire.reducedMotion).toBeUndefined();
  expect(out?.label).toStartWith("Decorative picture: ");
  expect(out?.label).not.toContain("rain");
});

test("fire with rain carries the window params", () => {
  const out = playerFire(input({ rain: UNITY, fire: fireLayer }));
  expect(out?.rain).toBe(rainParams);
  expect(out?.label).toContain("rain streaking down a window");
  expect(stageSelection(out as NonNullable<typeof out>).kind).toBe("both");
});

test("a muted or soloed-out fire is embers", () => {
  const muted = playerFire(
    input({ rain: UNITY, fire: { ...fireLayer, mute: true } }),
  );
  expect(muted?.fire.curves).toBe(EMBER_CURVES);
  expect(muted?.label).toContain("ember glow");
  const soloOut = playerFire(
    input({ rain: { ...UNITY, solo: true }, fire: fireLayer }),
  );
  expect(soloOut?.fire.curves).toBe(EMBER_CURVES);
  expect(soloOut?.rain).toBe(rainParams);
});

test("a muted rain layer is null, not absent", () => {
  const out = playerFire(
    input({ rain: { ...UNITY, mute: true }, fire: fireLayer }),
  );
  expect(out?.rain).toBeNull();
  expect(out?.label).not.toContain("rain");
  expect(stageSelection(out as NonNullable<typeof out>).kind).toBe("both");
});

test("quality, calm visuals and dim", () => {
  const layers = { rain: null, fire: fireLayer };
  expect(playerFire(input(layers, { visuals: "off" }))?.fire.quality).toBe(0);
  expect(playerFire(input(layers, { quality: "High" }))?.fire.quality).toBe(2);
  expect(
    playerFire(input(layers, { visuals: "calm" }))?.fire.reducedMotion,
  ).toBe(true);
  expect(playerFire(input(layers, { dim: true }))?.fire.dim).toBe(1);
  expect(playerQuality({ quality: "Low", visuals: "full" })).toBe(0);
  expect(playerQuality({ quality: "Medium", visuals: "full" })).toBe(1);
});

test("fire preset params flow into the label", () => {
  const params = FIRE_PRESETS["fire/wood-hearth"].layers[0].params;
  const out = playerFire(input({ rain: null, fire: { ...fireLayer, params } }));
  expect(out?.label).toContain("wood fire");
});
