// Renders a fire preset alone to a stereo WAV at one or more distances.
// Usage: bun tools/fire-render.ts <fire/preset-id> --sec N --distances 1,5,20 --out dir
import { mkdirSync, writeFileSync } from "node:fs";
import { Engine, writeWav } from "../packages/engine/src/index";
import { FIRE_PRESETS, type FirePresetId } from "../packages/scene/src/index";

const args = Bun.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : (args[i + 1] ?? fallback);
};
const id = (args[0] ?? "fire/wood-hearth") as FirePresetId;
const preset = FIRE_PRESETS[id];
if (!preset) throw new Error(`Unknown fire preset: ${id}`);
const seconds = Number(flag("--sec", "30"));
const out = flag("--out", ".");
const rate = 48000;
mkdirSync(out, { recursive: true });
for (const distance of flag("--distances", "1,5,20").split(",").map(Number)) {
  const mix = structuredClone(preset);
  const layer = mix.layers[0];
  layer.params.fire.distance = distance;
  const engine = new Engine({ sampleRate: rate, seed: mix.seed });
  engine.setMix(mix, 0);
  const frames = Math.round(seconds * rate);
  const l = new Float32Array(frames),
    r = new Float32Array(frames);
  for (let at = 0; at < frames; at += 128) {
    const n = Math.min(128, frames - at);
    engine.render(l.subarray(at, at + n), r.subarray(at, at + n), n);
  }
  const path = `${out}/${id.replace("/", "-")}-${distance}m.wav`;
  writeFileSync(path, writeWav(l, r, rate));
  console.log(path);
}
