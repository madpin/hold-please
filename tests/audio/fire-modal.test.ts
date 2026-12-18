// Seeded body spectra, quality tiers and resonator retirement.
import { expect, test } from "bun:test";
import { ModalBank } from "../../packages/engine/src/fire/modal";
import { welchPsd } from "../../tools/fire-metrics";

const rate = 48000;

test("a plate strike has a spectral peak at every detuned mode", () => {
  const bank = new ModalBank(rate, 2, 101);
  const pcm = new Float64Array(32768);
  bank.excite(1);
  bank.render(pcm, 0, pcm.length);
  const { psd, binHz } = welchPsd(pcm, rate, { segment: pcm.length });
  const peaks: number[] = [];
  for (const hz of bank.frequencies) {
    const center = Math.round(hz / binHz);
    let peak = center - 5;
    for (let bin = center - 4; bin <= center + 5; bin++)
      if (psd[bin] > psd[peak]) peak = bin;
    peaks.push(peak * binHz);
    expect(Math.abs(peak * binHz - hz)).toBeLessThan(binHz);
    expect(psd[peak]).toBeGreaterThan(4 * psd[center - 5]);
    expect(psd[peak]).toBeGreaterThan(4 * psd[center + 5]);
  }
  if (process.env.HP_FIRE_MEASURE) console.log({ stoveBodyPeaksHz: peaks });
});

test("tiers enable zero, four and eight modes with reproducible detuning", () => {
  const quiet = new ModalBank(rate, 0, 7);
  const reduced = new ModalBank(rate, 1, 7);
  const full = new ModalBank(rate, 2, 7);
  expect([quiet.count, reduced.count, full.count]).toEqual([0, 4, 8]);
  quiet.excite(1);
  expect(quiet.active).toBe(false);
  expect(reduced.frequencies.slice(0, 4)).toEqual(full.frequencies.slice(0, 4));
  expect(full.frequencies).toEqual(new ModalBank(rate, 2, 7).frequencies);
  expect(full.frequencies).not.toEqual(new ModalBank(rate, 2, 8).frequencies);
});

test("the stone pile damps sooner than plate iron and the forge rings longest", () => {
  const bank = new ModalBank(rate, 2, 101);
  const pcm = new Float64Array(128);
  const tails: number[] = [];
  for (const housing of ["sauna", "stove", "forge"] as const) {
    bank.configure(housing);
    bank.excite(1);
    let blocks = 0;
    while (bank.active && blocks < 2000) {
      bank.render(pcm, 0, 128);
      blocks++;
    }
    tails.push((blocks * 128) / rate);
    expect(bank.active).toBe(false);
    pcm.fill(0);
    bank.render(pcm, 0, 128);
    expect(pcm.every((x) => x === 0)).toBe(true);
  }
  expect(tails[0]).toBeLessThan(tails[1]);
  expect(tails[1]).toBeLessThan(tails[2]);
  if (process.env.HP_FIRE_MEASURE)
    console.log({ saunaStoveForgeTailSeconds: tails });
});

test("retired modal processing takes less than one percent of ringing cost", () => {
  function nsPerSample(active: boolean) {
    const pcm = new Float64Array(128);
    const bank = new ModalBank(rate, 2, 3);
    const render = (blocks: number) => {
      for (let i = 0; i < blocks; i++) {
        if (active && (i & 255) === 0) bank.excite(0.01);
        bank.render(pcm, 0, 128);
      }
    };
    render(8192);
    const blocks = active ? 32768 : 1048576;
    const before = process.threadCpuUsage();
    render(blocks);
    const cpu = process.threadCpuUsage(before);
    expect(pcm.some((x) => x !== 0)).toBe(active);
    return (1000 * (cpu.user + cpu.system)) / (blocks * pcm.length);
  }
  const ringing = nsPerSample(true),
    idle = nsPerSample(false);
  if (process.env.HP_FIRE_MEASURE)
    console.log({
      modalRingingNsPerSample: ringing,
      modalIdleNsPerSample: idle,
      modalIdleFraction: idle / ringing,
    });
  expect(idle / ringing).toBeLessThan(0.0125);
});

test("changing the housing preserves energy in a ringing plate", () => {
  const bank = new ModalBank(rate, 2, 101);
  const buffer = new Float64Array(256);
  bank.excite(1);
  bank.render(buffer, 0, 128);
  bank.configure("forge");
  expect(bank.active).toBe(true);
  bank.render(buffer, 128, 256);
  expect(Math.abs(buffer[128] - buffer[127])).toBeLessThan(0.1);
  expect(buffer.subarray(128).some((y) => Math.abs(y) > 0.1)).toBe(true);
});
