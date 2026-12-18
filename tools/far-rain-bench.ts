import { Engine } from "../packages/engine/src/index";
import { clampScene, createDefaultScene } from "../packages/scene/src/index";

for (const q of [0, 1, 2] as const) {
  const out: string[] = [];
  for (const x of [0, 0.5, 1]) {
    const sc: any = structuredClone(createDefaultScene(1));
    sc.rain.distance = x;
    const e = new Engine({ sampleRate: 48000, seed: 1, quality: q });
    e.setScene(clampScene(sc), 0);
    const l = new Float32Array(48000),
      r = new Float32Array(48000);
    e.render(l, r, 48000);
    const t = performance.now();
    for (let i = 0; i < 10; i++) e.render(l, r, 48000);
    out.push(
      `d${x}: ${((performance.now() - t) / 10 / 375).toFixed(4)} ms/block`,
    );
  }
  console.log(`tier ${q}`, out.join("  "));
}
