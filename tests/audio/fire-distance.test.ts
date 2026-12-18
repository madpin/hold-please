// Fixed-seed, dry listening excerpts isolate distance from the shared wind and room.
import { expect, spyOn, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Engine, writeWav } from "../../packages/engine/src/index";
import { Reverb } from "../../packages/engine/src/reverb";
import {
  FIRE_PRESETS,
  fireDirector,
  fireSlice,
} from "../../packages/scene/src/index";
import { levels, spectrum } from "../../tools/audio-analysis";

const rate = 48000;
const hearth = FIRE_PRESETS["fire/wood-hearth"];

function render(distance: number, debugFinite: boolean, seconds: number) {
  const mix = structuredClone(hearth);
  mix.shared.wind.speed = 0;
  mix.shared.env.reverb = 0;
  mix.layers[0].params.fire.distance = distance;
  const engine = new Engine({ sampleRate: rate, seed: mix.seed, debugFinite });
  engine.setMix(mix, 0);
  const left = new Float32Array(seconds * rate);
  const right = new Float32Array(left.length);
  engine.render(left, right, left.length);
  return { left, right };
}

function spectralLevels(left: Float32Array, right: Float32Array) {
  const a = spectrum(left);
  const b = spectrum(right);
  let total = 0;
  let weighted = 0;
  let low = 0;
  for (let k = 0; k < a.length; k++) {
    const hz = (k * rate) / (2 * (a.length - 1));
    const power = a[k] + b[k];
    total += power;
    weighted += power * hz;
    if (hz < 250) low += power;
  }
  return { centroid: weighted / total, lowShare: low / total };
}

test("fire-only roar is finite and grows quieter and darker with distance", () => {
  const dir = join(process.env.HP_OUT_DIR ?? ".out", "F1");
  mkdirSync(dir, { recursive: true });
  const rows = [1, 5, 20].map((distance) => {
    const { left, right } = render(distance, true, 6);
    expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(
      true,
    );
    const plain = render(distance, false, 2);
    expect(plain.left).toEqual(left.subarray(0, plain.left.length));
    expect(plain.right).toEqual(right.subarray(0, plain.right.length));
    writeFileSync(
      join(dir, `hearth-${distance}m.wav`),
      writeWav(left, right, rate),
    );
    const l = left.subarray(rate);
    const r = right.subarray(rate);
    const row = { distance, ...levels(l, r), ...spectralLevels(l, r) };
    expect(row.rms).toBeGreaterThan(-60);
    expect(row.peak).toBeLessThan(-1);
    return row;
  });
  const normal = render(hearth.layers[0].params.fire.distance, false, 2);
  expect(levels(normal.left, normal.right).rms).toBeGreaterThan(-60);
  for (let i = 1; i < rows.length; i++) {
    const near = rows[i - 1];
    const far = rows[i];
    const fall = (near.rms - far.rms) / Math.log2(far.distance / near.distance);
    expect(Math.abs(fall - 5)).toBeLessThanOrEqual(1.5);
    expect(far.centroid).toBeLessThan(near.centroid);
    expect(far.lowShare).toBeGreaterThan(near.lowShare);
  }
  writeFileSync(
    join(dir, "distance.json"),
    `${JSON.stringify(rows, null, 2)}\n`,
  );
});

test("the directed hearth loses 16–20 dB from 1 to 8 m with wind and room audible", () => {
  function energy(distance: number) {
    const mix = structuredClone(hearth);
    const params = mix.layers[0].params;
    params.fire.distance = distance;
    const engine = new Engine({ sampleRate: rate, seed: mix.seed });
    engine.setMix(mix, 0);
    engine.pushFireTimeline(fireDirector(fireSlice(mix.seed, params), 0, 8));
    const left = new Float32Array(8 * rate);
    const right = new Float32Array(left.length);
    engine.render(left, right, left.length);
    let sum = 0;
    for (let i = 0; i < left.length; i++) {
      const mid = 0.5 * (left[i] + right[i]);
      sum += mid * mid;
    }
    return sum / left.length;
  }
  const dropDb = 10 * Math.log10(energy(1) / energy(8));
  expect(dropDb).toBeGreaterThanOrEqual(16);
  expect(dropDb).toBeLessThanOrEqual(20);
});

test("auto space follows the audible fire room and explicit space takes priority", () => {
  const observe = spyOn(Reverb.prototype, "setSpace");
  try {
    for (const [kind, space] of [
      ["living", "room"],
      ["cabin", "cabin"],
      ["hall", "hall"],
      ["outdoors", "field"],
    ] as const) {
      const mix = structuredClone(hearth);
      mix.layers[0].params.room.kind = kind;
      const engine = new Engine({ sampleRate: rate, seed: 1 });
      const block = new Float32Array(128);
      engine.setMix(mix, 0);
      engine.render(block, block, 128);
      expect(observe.mock.lastCall?.[0]).toBe(space);
      engine.setParams({ env: { space: "forest" } }, 0);
      engine.render(block, block, 128);
      expect(observe.mock.lastCall?.[0]).toBe("forest");
    }
  } finally {
    observe.mockRestore();
  }
});
