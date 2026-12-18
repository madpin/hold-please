// Reference values for the far-rain metrics: stationary Gaussian noise (what "filtered static" scores).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  bandStats,
  blockGridLines,
  ENVELOPE_BANDS,
  RATE,
  spectralDrift,
  stereoBands,
} from "./far-rain-analysis";

export function gauss(seed: number, n: number) {
  let s = seed >>> 0;
  const uni = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s + 1) / 4294967297;
  };
  return Float32Array.from(
    { length: n },
    () => Math.sqrt(-2 * Math.log(uni())) * Math.cos(2 * Math.PI * uni()),
  );
}

if (import.meta.main) {
  const seconds = 28;
  const a = gauss(1, seconds * RATE);
  const b = gauss(2, seconds * RATE);
  const lines = ["metric,value"];
  for (const [lo, hi] of ENVELOPE_BANDS) {
    const s = bandStats(a, lo, hi);
    for (const k of ["slow", "patter", "rough", "kurtosis", "onsets"] as const)
      lines.push(`${k}_${lo}-${hi},${s[k].toPrecision(4)}`);
  }
  lines.push(`driftDb,${spectralDrift(a).toPrecision(4)}`);
  lines.push(`blockLineDb,${blockGridLines(a).toPrecision(4)}`);
  const st = stereoBands(a, b);
  for (const x of st)
    lines.push(
      `corr${x.center},${x.correlation.toPrecision(3)}`,
      `coh${x.center},${x.coherence.toPrecision(3)}`,
    );
  const out = lines.join("\n");
  console.log(out);
  if (process.argv[2])
    writeFileSync(join(process.argv[2], "reference.csv"), `${out}\n`);
}
