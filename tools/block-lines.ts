// Lists the strongest spectral lines at harmonics of the 375 Hz block rate for a preset render.
// CLI: bun tools/block-lines.ts <preset> [seconds] [reverb]
import type { PresetId } from "../packages/scene/src/index";
import { mono, renderPreset } from "./preset-render";
import { prominence, welchDb } from "./texture-analysis";

const BLOCK = 128;

export function blockLines(x: Float32Array, rate: number, size = 16384) {
  const binHz = rate / size;
  const prom = prominence(welchDb(x, size), binHz);
  const lines: { harmonic: number; hz: number; db: number }[] = [];
  for (let n = 1; n * (rate / BLOCK) < rate / 2 - 50; n++) {
    const hz = (n * rate) / BLOCK;
    const k = Math.round(hz / binHz);
    let db = Number.NEGATIVE_INFINITY;
    for (let j = k - 2; j <= k + 2; j++) db = Math.max(db, prom[j]);
    lines.push({ harmonic: n, hz, db });
  }
  return lines;
}

if (import.meta.main) {
  const [id, seconds = "22", reverb] = Bun.argv.slice(2);
  const rate = 48000;
  const x = mono(
    renderPreset(id as PresetId, Number(seconds), 2, {
      edit: (scene) => {
        if (reverb !== undefined) scene.env.reverb = Number(reverb);
      },
    }),
  ).subarray(2 * rate);
  const lines = blockLines(x, rate).sort((a, b) => b.db - a.db);
  for (const line of lines.slice(0, 8))
    console.log(
      `${line.hz.toFixed(0)} Hz (x${line.harmonic}): ${line.db.toFixed(2)} dB`,
    );
}
