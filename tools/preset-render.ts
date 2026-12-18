// Renders a preset the way the web player does: director timeline, 128-frame blocks.
// CLI: bun tools/preset-render.ts <preset> <seconds> <out.wav> [quality 0|1|2] [directed 1|0]
import { writeFileSync } from "node:fs";
import { Engine, writeWav } from "../packages/engine/src/index";
import {
  director,
  directorSlice,
  getPreset,
  type PresetId,
  type Scene,
} from "../packages/scene/src/index";

const BLOCK = 128;

export function renderPreset(
  id: PresetId,
  seconds: number,
  quality: 0 | 1 | 2,
  options: {
    directed?: boolean;
    rate?: number;
    edit?: (s: Scene) => void;
  } = {},
) {
  const { directed = true, rate = 48000 } = options;
  const preset = getPreset(id);
  if (!preset) throw new Error(`Unknown preset ${id}`);
  const scene = structuredClone(preset);
  options.edit?.(scene);
  const frames = Math.round(seconds * rate);
  const engine = new Engine({ sampleRate: rate, seed: scene.seed, quality });
  engine.setScene(scene, 0);
  const slice = directorSlice(scene);
  const pushed = new Set<number>();
  const left = new Float32Array(frames),
    right = new Float32Array(frames);
  for (let f = 0; f < frames; f += BLOCK) {
    // The player fetches each 300 s chunk and the next one 60 s before it ends.
    const t = f / rate,
      from = Math.floor(t / 300) * 300;
    if (directed)
      for (const start of [from, from + 300])
        if (!pushed.has(start) && (start === from || t >= from + 240)) {
          pushed.add(start);
          engine.pushTimeline(director(slice, start, 300));
        }
    const end = Math.min(f + BLOCK, frames);
    engine.render(left.subarray(f, end), right.subarray(f, end), end - f);
  }
  return { left, right };
}

export function mono({
  left,
  right,
}: {
  left: Float32Array;
  right: Float32Array;
}) {
  return Float32Array.from(left, (l, i) => 0.5 * (l + right[i]));
}

if (import.meta.main) {
  const [id, seconds, out, quality = "2", directed = "1"] = Bun.argv.slice(2);
  const { left, right } = renderPreset(
    id as PresetId,
    Number(seconds),
    Number(quality) as 0 | 1 | 2,
    { directed: directed === "1" },
  );
  writeFileSync(out, writeWav(left, right, 48000));
}
