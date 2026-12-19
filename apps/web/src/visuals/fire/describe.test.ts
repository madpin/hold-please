import { expect, test } from "bun:test";
import { FIRE_PRESETS, type FireParams } from "@hold-please/scene";
import { describeFire } from "./describe";

const base: FireParams = structuredClone(
  FIRE_PRESETS["fire/wood-hearth"].layers[0].params,
);
const withFuel = (fuel: Partial<FireParams["fuel"]>): FireParams => ({
  ...base,
  fuel: { ...base.fuel, ...fuel },
});
const withFire = (fire: Partial<FireParams["fire"]>): FireParams => ({
  ...base,
  fire: { ...base.fire, ...fire },
});

test("describes fuel and housing", () => {
  const text = describeFire(withFire({ housing: "hearth" }));
  expect(text).toStartWith("Decorative picture: a wood fire in a stone hearth");
  expect(describeFire(withFuel({ gas: 1, coal: 0, electric: 0 }))).toContain(
    "a gas fire",
  );
  expect(describeFire(withFuel({ coal: 1, gas: 0, electric: 0 }))).toContain(
    "a coal fire",
  );
  expect(describeFire(withFuel({ electric: 1, gas: 0, coal: 0 }))).toContain(
    "an electric fire",
  );
  expect(describeFire(withFire({ housing: "candle" }))).toContain(
    "a single candle flame",
  );
  expect(describeFire(withFire({ housing: "torch" }))).toContain(
    "a burning torch",
  );
  expect(describeFire(withFire({ housing: "pit" }))).toContain("in a fire pit");
});

test("describes the state", () => {
  expect(describeFire(withFire({ intensity: 0.05 }))).toContain(
    "glowing embers",
  );
  expect(describeFire(withFire({ intensity: 0.2 }))).toContain("burning low");
  expect(describeFire(withFire({ intensity: 0.5 }))).toContain(
    "burning steadily",
  );
  expect(describeFire(withFire({ intensity: 0.9 }))).toContain(
    "burning fiercely",
  );
});

test("muted fire is an ember glow, rain adds the window", () => {
  const muted = describeFire(base, { muted: true });
  expect(muted).toContain("banked to an ember glow");
  expect(muted).not.toContain("sparks");
  expect(muted).not.toContain("rain");
  expect(describeFire(base, { rain: true })).toContain(
    "rain streaking down a window",
  );
  expect(describeFire(base)).not.toContain("rain");
});
