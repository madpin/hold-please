// F6 evidence WAVs: stove door, flue length, embers ticks, chiminea, sauna and forge through FireVoice with a seeded wind voice.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EventRing } from "../packages/engine/src/events";
import { FireVoice } from "../packages/engine/src/fire/voice";
import { writeWav } from "../packages/engine/src/wav";
import { WindBus } from "../packages/engine/src/wind";
import { FIRE_PRESETS } from "../packages/scene/src";
import { levels } from "../tools/audio-analysis";
import { bandEnergyDb } from "../tools/fire-metrics";

const out = join(process.env.HP_OUT_DIR ?? ".out", "hold-please-audio", "F6");
mkdirSync(out, { recursive: true });
const rate = 48000,
  seconds = 16;
const results: Record<
  string,
  { rms: number; peak: number; hf: number; seed: number; distance: number }
> = {};
for (const [name, id, door, length, speed, moan] of [
  ["closed-stove-flue-4m", "fire/wood-stove", 0, 4, 0.6, 0.6],
  ["closed-stove-flue-8m", "fire/wood-stove", 0, 8, 0.6, 0.6],
  ["door-open", "fire/wood-stove", 1, 4, 0, 0],
  ["door-closed", "fire/wood-stove", 0, 4, 0, 0],
  ["embers-thermal-ticks", "fire/embers", 1, 4, 0, 0],
  ["chiminea", "fire/chiminea", 1, 4, 0.6, 0.45],
  ["sauna", "fire/sauna-stove", 1, 5, 0.35, 0.4],
  ["forge", "fire/forge", 1, 5, 0.35, 0.4],
] as const) {
  const mix = FIRE_PRESETS[id],
    seed = mix.seed;
  const p = structuredClone(mix.layers[0].params);
  const embers = name === "embers-thermal-ticks";
  if (embers) {
    p.fire.housing = "stove";
    p.stove.air = 0;
    p.stove.iron = 1;
    p.burn.roar = p.burn.hiss = p.burn.crackle = 0;
    p.fuel.moisture = 0;
  }
  p.fire.distance = 1.5;
  p.stove.door = door;
  p.flue.length = length;
  p.flue.moan = moan;
  const v = new FireVoice({ rate, seed, quality: 2, debugFinite: true });
  v.setParams(p, 0);
  if (embers)
    v.timeline.push(
      {
        v: 1,
        fv: 1,
        kind: "fire",
        seed,
        sliceHash: "F6",
        t0: 0,
        t1: 17,
        curves: {
          heat: [
            [0, 0.85],
            [3, 0],
            [17, 0],
          ],
          burn: [[0, 0]],
        },
        events: [],
      },
      0,
    );
  const wind = new WindBus(rate, seed, new EventRing());
  wind.configure({ wind: { ...mix.shared.wind, speed, gustiness: 0.6 } });
  const l = new Float32Array(rate * seconds),
    r = l.slice(),
    mid = l.slice();
  for (let frame = 0; frame < l.length; frame += 128) {
    if (speed && (frame === 3 * rate || frame === 10 * rate))
      wind.offer(
        {
          type: "gust",
          t: frame / rate,
          u: 0,
          amp: 0.85,
          rise: 1.75,
          fall: 3.25,
        },
        frame,
        1,
      );
    wind.block(frame, 0.0328, 0.00885);
    const ctx = {
      frame,
      timeSec: frame / rate,
      quality: 2 as const,
      windGust: wind.gust,
      windSpeed: wind.baseSpeed,
      layerGain: 0.6,
      rainPresent: false,
      rainLevel: 0,
    };
    v.block(ctx);
    for (let i = 0; i < 128; i++) {
      mid[frame + i] = v.fireMid[i];
      l[frame + i] = v.fireMid[i] + v.fireSide[i];
      r[frame + i] = v.fireMid[i] - v.fireSide[i];
    }
  }
  const { rms, peak } = levels(l, r);
  if (!Number.isFinite(peak) || peak >= -1 || !Number.isFinite(rms))
    throw Error(`${name} ${JSON.stringify({ peak, rms })}`);
  results[name] = {
    rms,
    peak,
    hf: bandEnergyDb(mid.subarray(rate), rate, 2000, 24000),
    seed,
    distance: p.fire.distance,
  };
  writeFileSync(join(out, `${name}.wav`), writeWav(l, r, rate));
}
console.log(JSON.stringify(results, null, 2));
