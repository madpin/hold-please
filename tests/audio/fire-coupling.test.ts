// Shared wind and rain-only transmission stay independent of the fire signal path.
import { expect, test } from "bun:test";
import { Engine, type EngineEvent } from "../../packages/engine/src/index";
import {
  createDefaultScene,
  FIRE_PRESETS,
  liftV1,
} from "../../packages/scene/src/index";

const rate = 48000;
function run(wind: boolean, muted: boolean, seconds: number) {
  const mix = liftV1(createDefaultScene(9));
  mix.shared.wind.speed = wind ? 1 : 0;
  mix.shared.env.space = "room";
  mix.shared.env.reverb = 0;
  mix.layers[0].mute = true;
  const fire = structuredClone(FIRE_PRESETS["fire/wood-hearth"].layers[0]);
  fire.params.burn.roar = 0;
  fire.mute = muted;
  mix.layers.push(fire);
  const engine = new Engine({ sampleRate: rate, seed: mix.seed });
  engine.setMix(mix, 0);
  const l = new Float32Array(seconds * rate),
    r = l.slice();
  engine.render(l, r, l.length);
  return { engine, l, r };
}

test("inactive layers leave shared wind audible and produce no rain events", () => {
  const wind = run(true, true, 2);
  expect(wind.l.some((x) => Math.abs(x) > 0.0001)).toBe(true);
  const open = run(true, false, 2);
  expect(open.l).toEqual(wind.l);
  expect(open.r).toEqual(wind.r);
  const events: EngineEvent[] = [];
  wind.engine.drainEvents(events);
  expect(events.every((e) => e.type === "gust")).toBe(true);
  const calm = run(false, true, 2);
  expect(calm.l.every((x) => x === 0)).toBe(true);
});

test("unmuting a silent fire keeps the existing rain trim sample-exact", () => {
  const mix = liftV1(createDefaultScene(9));
  mix.shared.env.space = "room";
  const fire = structuredClone(FIRE_PRESETS["fire/wood-hearth"].layers[0]);
  fire.params.burn.roar = 0;
  fire.mute = true;
  mix.layers.push(fire);
  const unchanged = new Engine({ sampleRate: rate, seed: mix.seed });
  const edited = new Engine({ sampleRate: rate, seed: mix.seed });
  for (const e of [unchanged, edited]) {
    e.setMix(mix, 0);
    e.render(new Float32Array(rate), new Float32Array(rate), rate);
  }
  edited.setLayer("fire", 0, false);
  const l = new Float32Array(rate),
    r = l.slice(),
    el = l.slice(),
    er = r.slice();
  unchanged.render(l, r, rate);
  edited.render(el, er, rate);
  expect(el).toEqual(l);
  expect(er).toEqual(r);
});
