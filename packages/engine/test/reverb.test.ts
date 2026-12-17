// Reverb decay, onset, slap reflection and quality tiers.
import { expect, test } from "bun:test";
import { measureReverb } from "../../../tools/reverb-analysis";
import { Engine } from "../src/engine";
import { Reverb } from "../src/reverb";

const table = [
  ["field", 0.4, 12],
  ["street", 1.2, 35],
  ["forest", 0.8, 20],
  ["room", 0.6, 8],
  ["car", 0.15, 3],
  ["none", 0.1, 0],
] as const;
for (const [space, rt60, preMs] of table) {
  test(
    space +
      " impulse has the specified pre-delay and RT60 in both reverb tiers",
    () => {
      for (const tier of [1, 2] as const) {
        const measured = measureReverb(space, tier);
        expect(Math.abs(measured.rt60 / rt60 - 1)).toBeLessThan(0.15);
        expect(measured.preMs).toBe(preMs);
      }
    },
  );
}

test("street has a −18 dB reflection at 90 ms", () => {
  const reverb = new Reverb(48000);
  reverb.setSpace("street");
  for (let i = 0; i <= 4320; i++) {
    if (i % 128 === 0) reverb.block();
    reverb.next(i === 0 ? 1 : 0);
  }
  expect(20 * Math.log10(reverb.mid)).toBeCloseTo(-18, 1);
});

test("tiers select zero, four and eight delay lines", () => {
  for (const tier of [0, 1, 2] as const) {
    const reverb = new Reverb(48000, tier);
    expect(reverb.lines).toBe(4 * tier);
    if (tier === 0) {
      reverb.block();
      for (let i = 0; i < 8192; i++) {
        reverb.next(1);
        expect(reverb.mid).toBe(0);
        expect(reverb.side).toBe(0);
      }
    }
  }
});

test("the default reverb return meets the −36 dBFS reference", () => {
  const size = 48000 * 10;
  const wet = new Engine({ seed: 1, sampleRate: 48000 });
  const dry = new Engine({ seed: 1, sampleRate: 48000 });
  dry.setParams({ env: { reverb: 0 } }, 0);
  const a = new Float32Array(size),
    b = new Float32Array(size);
  const c = new Float32Array(size),
    d = new Float32Array(size);
  wet.render(a, b, size);
  dry.render(c, d, size);
  let energy = 0;
  for (let i = 0; i < size; i++)
    energy += (a[i] - c[i]) ** 2 + (b[i] - d[i]) ** 2;
  expect(Math.abs(10 * Math.log10(energy / (2 * size)) + 36)).toBeLessThan(2);
});

test("a space edit takes effect on the next control block", () => {
  const steady = new Reverb(48000),
    edited = new Reverb(48000);
  for (let i = 0; i < 8192; i++) {
    if (i % 128 === 0) {
      steady.block();
      edited.block();
    }
    const input = (i % 71) / 71 - 0.5;
    steady.next(input);
    edited.next(input);
  }
  steady.block();
  edited.block();
  edited.setSpace("car");
  for (let i = 0; i < 128; i++) {
    steady.next(0);
    edited.next(0);
    expect(edited.mid).toBe(steady.mid);
    expect(edited.side).toBe(steady.side);
  }
});
