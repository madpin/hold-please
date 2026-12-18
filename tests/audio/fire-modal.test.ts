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

test("retired modal processing takes less than a few percent of ringing cost", () => {
  const pcm = new Float64Array(128);
  const cpu = () => {
    const t = process.threadCpuUsage();
    return t.user + t.system;
  };
  const ringingBank = new ModalBank(rate, 2, 3);
  const retiredBank = new ModalBank(rate, 2, 3);
  const ring = (blocks: number) => {
    for (let i = 0; i < blocks; i++) {
      if ((i & 255) === 0) ringingBank.excite(0.01);
      ringingBank.render(pcm, 0, 128);
    }
  };
  const retired = (blocks: number) => {
    for (let i = 0; i < blocks; i++) retiredBank.render(pcm, 0, 128);
  };
  ring(8192);
  retired(8192);
  // Structural: a silent bank is inactive and renders exact zeros.
  expect(retiredBank.active).toBe(false);
  pcm.fill(0);
  retiredBank.render(pcm, 0, 128);
  expect(pcm.every((x) => x === 0)).toBe(true);
  ringingBank.render(pcm, 0, 128);
  expect(pcm.some((x) => x !== 0)).toBe(true);
  // Interleave short slices of both and take the median ratio so a loaded
  // runner slows numerator and denominator together.
  const ratios: number[] = [];
  for (let rep = 0; rep < 9; rep++) {
    const a = cpu();
    ring(2048);
    const b = cpu();
    retired(65536);
    const c = cpu();
    ratios.push((c - b) / 32 / Math.max(1, b - a));
  }
  ratios.sort((x, y) => x - y);
  const fraction = ratios[4];
  if (process.env.HP_FIRE_MEASURE) console.log({ modalIdleFraction: fraction });
  expect(fraction).toBeLessThan(0.03);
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
