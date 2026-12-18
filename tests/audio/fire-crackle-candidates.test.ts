import { expect, test } from "bun:test";
import {
  Candidates,
  MAX_RATE,
} from "../../packages/engine/src/fire/candidates";
import { createDrive } from "../../packages/engine/src/fire/drive";
import { onsetRates } from "../../packages/engine/src/fire/species";

test("crackle thins identical absolute candidates and uniforms across bin reuse", () => {
  const streams = [new Candidates(101, 48000), new Candidates(101, 48000)];
  const rates = [0.2, 0.9].map((crackle) => {
    const d = createDrive(48000, 101, 2, false),
      r = new Float64Array(3);
    d.I = 1;
    d.p.burn.crackle = crackle;
    onsetRates(d, r);
    return r;
  });
  const accepted = [0, 0];
  for (let second = 0; second < 40; second++)
    for (let type = 0; type < 3; type++) {
      const [a, b] = streams.map((s) => s.bin(type, second));
      expect(a.count).toBe(b.count);
      expect(a.frames).toEqual(b.frames);
      expect(a.uniforms).toEqual(b.uniforms);
      for (let i = 0; i < a.count; i++) {
        const lo = a.uniforms[i * 4] < rates[0][type] / MAX_RATE[type],
          hi = b.uniforms[i * 4] < rates[1][type] / MAX_RATE[type];
        if (lo) {
          accepted[0]++;
          expect(hi).toBe(true);
        }
        if (hi) accepted[1]++;
      }
    }
  expect(accepted[1]).toBeGreaterThan(accepted[0]);
});
