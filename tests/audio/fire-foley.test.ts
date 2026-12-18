// Foley gate, director event ownership and sustained maximum-level stress.
import { expect, test } from "bun:test";
import { hash, Rng } from "../../packages/engine/src/dsp/rng";
import {
  createBuses,
  createDrive,
  DIRECTOR_KINDS,
} from "../../packages/engine/src/fire/drive";
import {
  type FireEngineEvent,
  FireEventRing,
} from "../../packages/engine/src/fire/events";
import { createFoley } from "../../packages/engine/src/fire/foley";
import { FIRE_BASE, FIRE_CODES } from "../../packages/engine/src/fire/ids";
import { BLOCK } from "../../packages/engine/src/fire/trims";

function fixture(rate = 48000) {
  const ring = new FireEventRing();
  const component = createFoley({
    rate,
    seed: 42,
    quality: 2,
    ring,
    rng: (offset, index) =>
      new Rng(hash(42, FIRE_BASE + FIRE_CODES.kettle + offset, index)),
  });
  const drive = createDrive(rate, 42, 2, true);
  const bus = createBuses();
  return { ring, component, drive, bus };
}

test("closed gate accepts steam at frame 127 and owns its event payload", () => {
  const { drive, component, bus } = fixture();
  drive.events.count = 1;
  drive.events.kind[0] = DIRECTOR_KINDS.indexOf("steam");
  drive.events.at[0] = 127;
  component.block(drive);
  expect(component.gate.target).toBe(1);
  drive.events.count = 0;
  drive.events.kind[0] = DIRECTOR_KINDS.indexOf("ignite");
  component.gate.step();
  component.render(drive, bus);
  expect(bus.foley.mid.every((v) => v === 0)).toBe(true);
  drive.frame += BLOCK;
  component.block(drive);
  expect(component.gate.target).toBe(1);
  component.gate.step();
  component.render(drive, bus);
  expect(bus.foley.mid.some((v) => v !== 0)).toBe(true);
  drive.frame = 3 * drive.rate;
  component.block(drive);
  while (component.gate.active) component.gate.step();
  expect(component.gate.value).toBe(0);
});

test("quality zero keeps only the clock and combustion events belong to other components", () => {
  const { drive, component, ring } = fixture();
  const e = drive.events;
  for (const [j, kind] of (
    ["logAdded", "collapse", "flare", "ignite"] as const
  ).entries())
    e.kind[j] = DIRECTOR_KINDS.indexOf(kind);
  e.count = 4;
  component.block(drive);
  expect(component.gate.target).toBe(0);
  drive.quality = 0;
  e.kind[0] = DIRECTOR_KINDS.indexOf("poker");
  drive.p.foley.poker = 1;
  component.block(drive);
  expect(component.gate.target).toBe(0);
  drive.p.foley.clock = 0.5;
  component.block(drive);
  expect(component.gate.target).toBe(1);
  expect(ring.drain([])).toBe(0);
});

test("ten minutes of maximum-level foley with stacked director events stay finite and bounded", () => {
  const { drive, component, bus, ring } = fixture();
  const p = drive.p.foley;
  p.kettle = p.poker = p.purr = p.clock = p.night = 1;
  const e = drive.events;
  for (let j = 0; j < 12; j++) {
    const kind = (["poker", "steam", "kettle", "purr"] as const)[j % 4];
    e.kind[j] = DIRECTOR_KINDS.indexOf(kind);
    e.at[j] = Math.floor(j / 4) * 51;
    e.a[j] = kind === "purr" ? 20 : 0.1;
    e.b[j] = 0.1;
    e.c[j] = 1;
    e.cool[j] = 0.3;
  }
  let peak = 0;
  for (; drive.frame < 600 * drive.rate; drive.frame += BLOCK) {
    e.count = drive.frame % (BLOCK * 500) === 0 ? 12 : 0;
    component.block(drive);
    component.gate.step();
    bus.foley.mid.fill(0);
    bus.foley.side.fill(0);
    component.render(drive, bus);
    for (let i = 0; i < BLOCK; i++) {
      peak = Math.max(
        peak,
        Math.abs(bus.foley.mid[i]) + Math.abs(bus.foley.side[i]),
      );
    }
    if (drive.frame === 0) {
      const events: FireEngineEvent[] = [];
      expect(ring.drain(events)).toBe(3);
      expect(events.map((e) => [e.kind, e.frame])).toEqual([
        ["poker", 0],
        ["poker", 51],
        ["poker", 102],
      ]);
    }
  }
  if (process.env.HP_FIRE_MEASURE) console.log({ foleyStressPeak: peak });
  expect(peak).toBeGreaterThan(0.01);
  expect(peak).toBeLessThan(1);
}, 30000);

test("tier one retains isolated owl calls while tier two adds stereo crickets", () => {
  const { drive, component, bus } = fixture(16000);
  drive.quality = 1;
  drive.p.foley.night = 1;
  let audible = 0;
  for (; drive.frame < drive.rate * 30; drive.frame += BLOCK) {
    bus.foley.mid.fill(0);
    bus.foley.side.fill(0);
    component.block(drive);
    component.gate.step();
    component.render(drive, bus);
    for (const sample of bus.foley.mid) if (sample !== 0) audible++;
    expect(bus.foley.side.every((v) => v === 0)).toBe(true);
  }
  expect(audible).toBeGreaterThan(0.5 * drive.rate);
  expect(audible).toBeLessThan(1.1 * drive.rate);
  drive.quality = 2;
  let wide = false;
  for (let j = 0; j < 100; j++) {
    drive.frame += BLOCK;
    component.block(drive);
    component.gate.step();
    component.render(drive, bus);
    wide ||= bus.foley.side.some((v) => v !== 0);
  }
  expect(wide).toBe(true);
});
