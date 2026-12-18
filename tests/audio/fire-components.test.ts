import { expect, test } from "bun:test";
import {
  FIRE_DEFAULTS,
  newFireParams,
} from "../../packages/engine/src/fire/defaults";
import * as audio from "../../packages/engine/src/fire/derive";
import {
  type FireEngineEvent,
  FireEventRing,
} from "../../packages/engine/src/fire/events";
import { Gate } from "../../packages/engine/src/fire/gate";
import * as scene from "../../packages/scene/src";

test("the worklet mirrors all fire defaults and housing, size, distance and fuel acoustics", () => {
  const defaults = Object.fromEntries(
    Object.entries(scene.FIRE_PARAMS).map(([group, params]) => [
      group,
      Object.fromEntries(
        Object.entries(params).map(([key, v]) => [key, v.default]),
      ),
    ]),
  );
  expect(defaults).toEqual(FIRE_DEFAULTS);
  const copy = newFireParams();
  copy.fire.intensity = 0;
  expect(FIRE_DEFAULTS.fire.intensity).toBe(0.6);
  expect(audio.HOUSINGS).toEqual(scene.HOUSINGS);
  for (const housing of Object.keys(
    scene.HOUSINGS,
  ) as (keyof typeof scene.HOUSINGS)[])
    for (const door of [0, 0.3, 1])
      expect(audio.housingEnclosure(housing, door)).toEqual(
        scene.housingEnclosure(housing, door),
      );
  for (const size of [0, 0.02, 0.5, 0.75, 1]) {
    expect(audio.fireDiameter(size)).toBe(scene.fireDiameter(size));
    expect(audio.flickerHz(size)).toBe(scene.flickerHz(size));
    const fuels = { gas: 0.2, coal: 0.3, electric: size * 0.5 };
    expect(audio.woodFraction(fuels)).toBe(scene.woodFraction(fuels));
  }
  for (const d of [0.3, 1, 2.5, 5, 8, 20, 30])
    expect(audio.fireDb(d)).toBe(scene.fireDb(d));
});
test("visual ring retains its newest 256 events and drains strictly before a frame", () => {
  const ring = new FireEventRing(),
    out: FireEngineEvent[] = [];
  for (let i = 0; i < 300; i++) ring.emit("pop", i, 0.25, 0.4);
  expect(ring.drain(out, 50)).toBe(6);
  expect(out[0]).toEqual({ kind: "pop", frame: 44, x: 0.25, amp: 0.4 });
  expect(ring.drain(out)).toBe(250);
  expect(out.map((e) => e.frame)).toEqual(
    Array.from({ length: 256 }, (_, i) => 44 + i),
  );
});
test("visual events from different voices drain in sample order", () => {
  const ring = new FireEventRing(),
    out: FireEngineEvent[] = [];
  ring.emit("relay", 127, 0, 0.5);
  ring.emit("tick", 32, 0, 0.1);
  expect(ring.drain(out, 33)).toBe(1);
  expect(out[0].kind).toBe("tick");
  expect(ring.drain(out)).toBe(1);
  expect(out[1].kind).toBe("relay");
});

test("the gate rises and falls linearly over 50 ms including the final partial quantum", () => {
  const gate = new Gate(48000);
  gate.target = 1;
  for (let i = 0; i < 18; i++) gate.step();
  expect(gate.value).toBeCloseTo(0.96, 9);
  gate.step();
  expect(gate.value).toBe(1);
  gate.step();
  expect(gate.gain.every((v) => v === 1)).toBe(true);
  gate.target = 0;
  for (let i = 0; i < 19; i++) gate.step();
  expect(gate.active).toBe(false);
  expect(gate.value).toBe(0);
});
