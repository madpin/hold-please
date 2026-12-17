// Schroeder backward integration of a stereo impulse response.
import { Reverb, SPACES } from "../packages/engine/src/reverb";

export function measureReverb(space: keyof typeof SPACES, quality: 1 | 2 = 2) {
  const rate = 48000;
  const reverb = new Reverb(rate, quality);
  reverb.setSpace(space);
  const energy = new Float64Array(
    Math.ceil((SPACES[space].rt60 * 2 + 0.1) * rate),
  );
  let onset = -1;
  for (let i = 0; i < energy.length; i++) {
    if (i % 128 === 0) reverb.block();
    reverb.next(i === 0 ? 1 : 0);
    energy[i] = reverb.mid ** 2 + reverb.side ** 2;
    if (energy[i] > 0 && onset < 0) onset = i;
  }
  for (let i = energy.length - 2; i >= 0; i--) energy[i] += energy[i + 1];
  // Use the standard T30 interval (−5 to −35 dB).
  let n = 0,
    sumX = 0,
    sumY = 0,
    sumXY = 0,
    sumXX = 0;
  for (let i = onset; i < energy.length; i++) {
    const db = 10 * Math.log10(energy[i] / energy[0]);
    if (db > -5) continue;
    if (db < -35) break;
    const t = (i - onset) / rate;
    n++;
    sumX += t;
    sumY += db;
    sumXY += t * db;
    sumXX += t * t;
  }
  return {
    rt60: (-60 * (n * sumXX - sumX ** 2)) / (n * sumXY - sumX * sumY),
    preMs: (onset / rate) * 1000,
  };
}
