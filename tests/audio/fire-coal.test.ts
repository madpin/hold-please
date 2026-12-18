import { expect, test } from "bun:test";
import { hash, Rng } from "../../packages/engine/src/dsp/rng";
import { createCoal } from "../../packages/engine/src/fire/coal";
import { createBuses, createDrive } from "../../packages/engine/src/fire/drive";
import {
  type FireEngineEvent,
  FireEventRing,
} from "../../packages/engine/src/fire/events";
import { BLOCK, EVENT_FLOOR } from "../../packages/engine/src/fire/trims";
import { welchPsd } from "../../tools/fire-metrics";

const rate = 48000;

function capture(coal: number) {
  const ring = new FireEventRing();
  const seed = 113;
  const component = createCoal({
    rate,
    seed,
    quality: 2,
    ring,
    rng: (offset, i) => new Rng(hash(seed, offset, i)),
  });
  const d = createDrive(rate, seed, 2, true),
    bus = createBuses();
  d.p.fuel.coal = coal;
  d.p.burn.crackle = d.p.burn.roar = 0.5;
  d.I = 0.55;
  d.d.eventFloor = EVENT_FLOOR;
  const clicks = new Float32Array(60 * rate);
  const rumble = new Float32Array(rate * 4);
  const events: FireEngineEvent[] = [];
  for (let frame = 0; frame < clicks.length; frame += BLOCK) {
    d.frame = frame;
    component.block(d);
    component.gate.step();
    bus.events.mid.fill(0);
    bus.low.mid.fill(0);
    component.render(d, bus);
    clicks.set(bus.events.mid, frame);
    if (frame < rumble.length) rumble.set(bus.low.mid, frame);
    ring.drain(events);
  }
  return { clicks, rumble, events };
}

function rms(x: Float32Array, start: number, length: number) {
  let sum = 0;
  for (let i = start; i < start + length; i++) sum += x[i] ** 2;
  return Math.sqrt(sum / length);
}

test("coal rumble sits below 120 Hz and glassy modes ring at high Q", () => {
  const reports = [];
  for (const fraction of [0.9, 1]) {
    const { events, clicks, rumble } = capture(fraction);
    const perSecond = events.length / 60;
    expect(perSecond).toBeGreaterThanOrEqual(0.3);
    expect(perSecond).toBeLessThanOrEqual(3);
    const { psd, frequencies } = welchPsd(rumble, rate, { segment: 8192 });
    const lowShare =
      psd.reduce((sum, p, k) => sum + (frequencies[k] < 120 ? p : 0), 0) /
      psd.reduce((a, b) => a + b);
    expect(lowShare).toBeGreaterThan(0.75);
    let measured = 0,
      clinks = 0;
    for (let i = 1; i < events.length - 1; i++) {
      const start = events[i].frame;
      if (
        start - events[i - 1].frame < rate * 0.2 ||
        events[i + 1].frame - start < rate * 0.2
      )
        continue;
      // Estimate frequency from rising zero crossings and the amplitude time constant
      // from equal RMS windows 10 ms apart. For a single damped mode Q = π f τ.
      let first = 0,
        last = 0,
        crosses = 0;
      for (let j = start + 1; j < start + 0.02 * rate; j++) {
        if (clicks[j - 1] <= 0 && clicks[j] > 0) {
          if (!crosses++) first = j;
          last = j;
        }
      }
      const hz = ((crosses - 1) * rate) / (last - first);
      if (hz < 3000) {
        clinks++;
        continue;
      }
      const early = rms(clicks, start + 0.002 * rate, 0.004 * rate);
      const late = rms(clicks, start + 0.012 * rate, 0.004 * rate);
      const tau = 0.01 / Math.log(early / late);
      const q = Math.PI * hz * tau;
      expect(q).toBeGreaterThanOrEqual(50);
      expect(q).toBeLessThanOrEqual(200);
      expect(hz).toBeLessThanOrEqual(8000);
      expect(tau).toBeGreaterThanOrEqual(0.01);
      expect(tau).toBeLessThanOrEqual(0.06);
      if (!measured++)
        reports.push({
          fraction,
          perSecond,
          lowShare,
          hz,
          tauMs: tau * 1000,
          q,
        });
    }
    expect(measured).toBeGreaterThan(5);
    expect(clinks).toBeGreaterThan(0);
  }
  if (process.env.F5_REPORT) console.log(JSON.stringify(reports));
});
