// Gas ignition timing, slider hysteresis and candle substitution.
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
import { createGas } from "../../packages/engine/src/fire/gas";
import { BLOCK } from "../../packages/engine/src/fire/trims";

function burner(rate = 48000) {
  const ring = new FireEventRing(),
    drive = createDrive(rate, 12, 2, true),
    bus = createBuses();
  const gas = createGas({
    rate,
    seed: 12,
    quality: 2,
    ring,
    rng: (offset, index) => new Rng(hash(12, offset, index)),
  });
  drive.I = 0.8;
  drive.p.burn.hiss = drive.p.burn.roar = 0;
  let frame = 0;
  function step(fraction: number, director = -1) {
    for (const pair of Object.values(bus)) {
      pair.mid.fill(0);
      pair.side.fill(0);
    }
    drive.frame = frame;
    drive.p.fuel.gas = fraction;
    drive.events.count = director >= 0 ? 1 : 0;
    drive.events.at[0] = director;
    drive.events.kind[0] = DIRECTOR_KINDS.indexOf("ignite");
    gas.block(drive);
    if (gas.gate.active) {
      gas.gate.step();
      gas.render(drive, bus);
    }
    frame += BLOCK;
    const events: FireEngineEvent[] = [];
    ring.drain(events);
    return events;
  }
  return { drive, step, bus };
}

test("a gas burner lights on the director sample with short body and swept-noise tails", () => {
  for (const rate of [8000, 44100, 48000]) {
    const { step, bus } = burner(rate);
    expect(step(1)).toEqual([]);
    const offset = 75;
    expect(step(1, offset)).toMatchObject([
      { kind: "ignite", frame: BLOCK + offset },
    ]);
    expect(bus.low.mid.slice(0, offset + 1).every((v) => v === 0)).toBe(true);
    expect(bus.low.mid.slice(offset + 1).some((v) => Math.abs(v) > 1e-10)).toBe(
      true,
    );
    expect(bus.bed.mid.slice(offset + 1).some((v) => Math.abs(v) > 1e-10)).toBe(
      true,
    );
    let elapsed = BLOCK - offset;
    while (elapsed < 0.31 * rate) {
      expect(step(1)).toEqual([]);
      if (elapsed >= 0.15 * rate)
        expect(bus.low.mid.every((v) => v === 0)).toBe(true);
      if (elapsed >= 0.17 * rate && elapsed < 0.26 * rate)
        expect(bus.bed.mid.some((v) => Math.abs(v) > 1e-10)).toBe(true);
      elapsed += BLOCK;
    }
    step(1);
    expect(bus.bed.mid.every((v) => v === 0)).toBe(true);
  }
});

test("gas fraction crossing has hysteresis and a three-second cooldown", () => {
  const { step } = burner(8000);
  expect(step(0.49)).toEqual([]);
  expect(step(0.51)).toMatchObject([{ kind: "ignite", frame: BLOCK }]);
  expect(step(0.4)).toEqual([]);
  expect(step(0.7)).toEqual([]);
  for (let i = 0; i < 200; i++) expect(step(i % 2 ? 0.51 : 0.49)).toEqual([]);
  expect(step(0.44)).toEqual([]);
  expect(step(0.51)).toMatchObject([{ kind: "ignite" }]);
});

test("candle housing suppresses an active ignition and both trigger sources", () => {
  const { drive, step, bus } = burner();
  step(0.4);
  step(1, 100);
  drive.p.fire.housing = "candle";
  expect(step(0.4)).toEqual([]);
  expect(step(1, 32)).toEqual([]);
  for (const pair of Object.values(bus))
    expect(pair.mid.every((v) => v === 0)).toBe(true);
});
