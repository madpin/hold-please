import { expect, test } from "bun:test";
import { blockLines } from "../../tools/block-lines";
import { mono, renderPreset } from "../../tools/preset-render";

test.each(["window-storm", "tent-downpour"] as const)(
  "%s block harmonics stay within 3 dB of neighbouring bins",
  (id) => {
    const rate = 48000;
    const signal = mono(renderPreset(id, 22, 2)).subarray(2 * rate);
    for (const { hz, db } of blockLines(signal, rate))
      expect(db, `${hz} Hz`).toBeLessThanOrEqual(3);
  },
);
