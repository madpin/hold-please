// Planar PCM fixture hashes through the optional layer mixer.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { endianness } from "node:os";
import { join } from "node:path";
import { Engine } from "../../packages/engine/src/index";
import { liftV1, PRESETS, SceneSchema } from "../../packages/scene/src/index";
import { type AudioHashes, fixturesDir } from "../../tools/make-fixtures";

const { _meta, ...fixtures } = JSON.parse(
  readFileSync(join(fixturesDir, "audio-hashes.json"), "utf8"),
) as Record<string, AudioHashes>;
const rate = 48000;
function bytes(channel: Float32Array, frames: number) {
  const view = Buffer.from(channel.buffer, 0, frames * 4);
  return endianness() === "LE" ? view : Buffer.from(view).swap32();
}

for (const [file, hashes] of Object.entries(fixtures)) {
  const scene = SceneSchema.parse(
    JSON.parse(readFileSync(join(fixturesDir, "scenes", file), "utf8")),
  );
  const seconds = Object.hasOwn(PRESETS, file.slice(0, -5))
    ? ([2, 10] as const)
    : ([2] as const);
  for (const mode of ["lifted", "removed", "muted"] as const) {
    test(`rain PCM matches v1 fixtures with ${mode} layer setup: ${file}`, () => {
      const engine = new Engine({
        sampleRate: rate,
        seed: scene.seed,
        warmup: false,
        pairTrimDb: mode === "muted" ? 0 : undefined,
      });
      engine.setMix(liftV1(scene), 0);
      if (mode === "removed") {
        engine.setLayer("fire", 0, false);
        engine.removeLayer("fire");
      } else if (mode === "muted") engine.setLayer("fire", 0, true);
      const left = new Float32Array(rate * seconds[seconds.length - 1]);
      const right = new Float32Array(left.length);
      engine.render(left, right, left.length);
      for (const duration of seconds) {
        const frames = duration * rate;
        expect(hashes[`${duration}s`]).toBe(
          new Bun.CryptoHasher("sha256")
            .update(bytes(left, frames))
            .update(bytes(right, frames))
            .digest("hex"),
        );
      }
    });
  }
}

for (const action of ["mute", "remove"] as const) {
  test(`settled rain PCM after a playing fire fades on ${action}`, () => {
    const scene = structuredClone(PRESETS["window-storm"]);
    scene.env.space = "room";
    scene.env.reverb = 0;
    scene.master.tone = 0;
    const options = { sampleRate: rate, seed: scene.seed, pairTrimDb: 0 };
    const rain = new Engine(options);
    const mixed = new Engine(options);
    rain.setScene(scene);
    mixed.setScene(scene);
    mixed.setLayer("fire", 0, false);
    const channels = () =>
      [new Float32Array(rate / 2), new Float32Array(rate / 2)] as const;
    const reference = channels(),
      result = channels();
    function advance() {
      rain.render(...reference, reference[0].length);
      mixed.render(...result, result[0].length);
    }
    advance();
    expect(result[0]).not.toEqual(reference[0]);
    if (action === "mute") mixed.setLayer("fire", 0, true);
    else mixed.removeLayer("fire");
    advance();
    advance();
    expect(result).toEqual(reference);
  });
}
