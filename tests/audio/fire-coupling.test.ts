// Shared wind and rain-only transmission stay independent of the fire signal path.
import { expect, test } from "bun:test";
import {
  Engine,
  type EngineEvent,
  type FireVoice,
} from "../../packages/engine/src/index";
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
  fire.params.burn.hiss = 0;
  fire.params.fuel.moisture = 0;
  fire.params.burn.crackle = 0;
  fire.params.flue.moan = 0;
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
  fire.params.burn.hiss = 0;
  fire.params.fuel.moisture = 0;
  fire.params.burn.crackle = 0;
  fire.params.flue.moan = 0;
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

test("the rain duck tracks distance-attenuated bed gain over one second", () => {
  const mix = liftV1(createDefaultScene(9));
  const rain = mix.layers[0];
  if (rain.type !== "rain") throw new Error("Missing rain");
  rain.params.rain.distance = 0;
  rain.params.rain.intensity = 0.9;
  mix.layers.push(structuredClone(FIRE_PRESETS["fire/wood-hearth"].layers[0]));
  const engine = new Engine({ sampleRate: rate, seed: mix.seed });
  engine.setMix(mix, 0);
  const buffer = new Float32Array(2 * rate),
    right = buffer.slice();
  const state = engine as unknown as { fire: FireVoice };
  const level = () => state.fire.drive.rain.level;
  engine.render(buffer, right, buffer.length);
  const near = level();
  engine.setParams({ rain: { distance: 1 } }, 0);
  engine.render(buffer, right, 128);
  expect(level()).toBeGreaterThan(near * 0.99);
  engine.render(buffer, right, buffer.length);
  expect(level()).toBeLessThan(near / 2);
});

for (const action of ["mute", "remove"] as const) {
  test(`window transmission fades with the fire on ${action}`, () => {
    const mix = liftV1(createDefaultScene(9));
    mix.shared.env.listener = "indoors";
    const fire = structuredClone(FIRE_PRESETS["fire/wood-hearth"].layers[0]);
    fire.params.room.windowOpen = 1;
    mix.layers.push(fire);
    fire.params.burn.roar = 0;
    fire.params.burn.hiss = 0;
    fire.params.fuel.moisture = 0;
    fire.params.burn.crackle = 0;
    fire.params.flue.moan = 0;
    mix.shared.env.space = "room";
    mix.shared.env.reverb = 0;
    mix.shared.master.tone = 0;
    mix.layers[0].gain = -12;
    const source = () => {
      const engine = new Engine({
        sampleRate: rate,
        seed: mix.seed,
        pairTrimDb: 0,
      });
      engine.setMix(mix, 0);
      return engine;
    };
    const edited = source(),
      open = source(),
      closed = source();
    closed.setFireParams({ room: { windowOpen: 0 } }, 0);
    const frames = 128,
      l = new Float32Array(frames),
      r = l.slice(),
      a = l.slice(),
      b = l.slice();
    function block() {
      edited.render(l, r, frames);
      open.render(a, r, frames);
      closed.render(b, r, frames);
    }
    block();
    expect(l).toEqual(a);
    if (action === "mute") edited.setLayer("fire", 0, true);
    else edited.removeLayer("fire");
    const blocks = Math.ceil((0.2 * rate) / frames);
    let excursion = 0,
      error = 0;
    for (let n = 1; n <= blocks; n++) {
      block();
      const openness = 1 - n / blocks;
      for (let i = 0; i < frames; i++) {
        excursion = Math.max(excursion, Math.abs(a[i] - b[i]));
        error = Math.max(
          error,
          Math.abs(l[i] - (b[i] + openness * (a[i] - b[i]))),
        );
      }
    }
    expect(excursion).toBeGreaterThan(0.001);
    expect(error).toBeLessThan(1e-7);
  });
}
