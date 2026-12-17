// Sliced throughput measurement for the full-quality audio engine.
import { Engine } from "@hold-please/engine";
import { createDefaultScene, PARAMS } from "@hold-please/scene";
export const HIGH_THRESHOLD = 8,
  MEDIUM_THRESHOLD = 4;
export const tierFor = (speed: number) =>
  speed >= HIGH_THRESHOLD ? 2 : speed >= MEDIUM_THRESHOLD ? 1 : 0;
export async function benchmark(rate: number) {
  const scene = createDefaultScene(1);
  scene.rain.intensity = 1;
  scene.rain.distance = 0;
  scene.rain.closeness = 1;
  scene.rain.dropSize = PARAMS.rain.dropSize.max;
  Object.assign(scene.wind, { speed: 1, gustiness: 1, howl: 1, rustle: 1 });
  Object.assign(scene.thunder, { rate: 12, power: 1, roll: 1 });
  scene.env.listener = "car";
  scene.env.space = "street";
  scene.env.reverb = 1;
  scene.master.tone = 0.25;
  for (const key of Object.keys(
    scene.surfaces,
  ) as (keyof typeof scene.surfaces)[])
    scene.surfaces[key] = Number(PARAMS.surfaces[key].available);
  const engine = new Engine({ sampleRate: rate, seed: 1, quality: 2 });
  scene.thunder.distance = 0.1;
  scene.thunder.delayMode = "compressed";
  engine.setScene(scene, 0);
  for (let voice = 0; voice < 3; voice++)
    engine.triggerStrike({
      u: 0,
      z: 0,
      beta: 1,
      bearing: voice - 1,
      strokes: 3,
      seed: voice + 1,
    });
  const l = new Float32Array(128),
    r = new Float32Array(128);
  let elapsed = 0,
    frames = 0;
  while (frames < rate) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const begin = performance.now();
    do {
      engine.render(l, r, 128);
      frames += 128;
    } while (frames < rate && performance.now() - begin < 3);
    elapsed += performance.now() - begin;
  }
  const speed = (1000 * frames) / rate / elapsed;
  console.info("Rain engine benchmark", speed, "× real time");
  return speed;
}
