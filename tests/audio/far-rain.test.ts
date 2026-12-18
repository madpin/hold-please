// Far-rain model (rain.distance up to 800 m): texture, line-free spectrum, stereo, level law,
// near-field regression, wind filtering and CPU. Numbers 'recorded from master before the far-rain
// model' were rendered with tools/far-rain-probe.ts on origin/master (d826c37), default scene seed 1,
// thunder off, quality 2, 20 s, first 2 s skipped.
import { describe, expect, test } from "bun:test";
import { Engine } from "../../packages/engine/src";
import {
  clampScene,
  createDefaultScene,
  getPreset,
  type Scene,
} from "../../packages/scene/src";
import { blockLines } from "../../tools/block-lines";
import {
  bandpass,
  blockGridLines,
  mono,
  RATE,
  sliderFor,
  spectralDrift,
  summarize,
} from "../../tools/far-rain-analysis";
import { gauss } from "../../tools/far-rain-reference";

type Quality = 0 | 1 | 2;
const SKIP = 2 * RATE;

function sceneAt(meters: number, name = "default"): Scene {
  const scene =
    name === "default"
      ? structuredClone(createDefaultScene(1))
      : (structuredClone(getPreset(name as "drizzle-leaves")) as Scene);
  scene.rain.distance = Math.min(1, sliderFor(meters));
  scene.thunder.rate = 0;
  return scene;
}

function render(
  scene: Scene,
  seconds: number,
  options: { quality?: Quality; solo?: "wind" } = {},
) {
  const engine = new Engine({
    sampleRate: RATE,
    seed: scene.seed,
    quality: options.quality ?? 2,
    solo: options.solo,
  });
  engine.setScene(clampScene(scene), 0);
  const n = Math.round(seconds * RATE);
  const left = new Float32Array(n),
    right = new Float32Array(n);
  engine.render(left, right, n);
  return { left, right };
}

const cache = new Map<string, ReturnType<typeof analyse>>();
function analyse(meters: number, name = "default", seconds = 20) {
  const { left, right } = render(sceneAt(meters, name), seconds);
  let mid = 0,
    side = 0,
    bad = 0;
  for (let i = SKIP; i < left.length; i++) {
    mid += (left[i] + right[i]) ** 2 / 4;
    side += (left[i] - right[i]) ** 2 / 4;
    if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) bad++;
  }
  return {
    ...summarize(left, right),
    msDb: 10 * Math.log10(side / mid),
    bad,
    body: mono(left, right).subarray(SKIP),
  };
}
const at = (meters: number, name = "default") => {
  const key = `${name}@${meters}`;
  let value = cache.get(key);
  if (!value) {
    value = analyse(meters, name);
    cache.set(key, value);
  }
  return value;
};

describe("far rain texture", () => {
  // 'recorded from master before the far-rain model': drift 1.22 dB at 800 m, band kurtosis 3.0-3.1.
  const OLD_DRIFT_800 = 1.22;
  const OLD_KURTOSIS = 3.1;
  const reference = spectralDrift(gauss(1, 18 * RATE));

  test.each([200, 400, 800])(
    "%i m is not a static lowpassed noise: spectral drift >= 1.5x the reference",
    (m) => {
      expect(at(m).drift).toBeGreaterThanOrEqual(1.5 * reference);
    },
  );

  test.each([400, 800])(
    "%i m drift exceeds the old model (1.22 dB at 800 m)",
    (m) => {
      expect(at(m).drift).toBeGreaterThan(OLD_DRIFT_800);
    },
  );

  test("band-envelope kurtosis in 300-1k is heavy-tailed (>= 3.5 at 400 m, above the old 3.1)", () => {
    expect(at(400).bands[0].kurtosis).toBeGreaterThanOrEqual(3.5);
    for (const m of [200, 800])
      expect(at(m).bands[0].kurtosis).toBeGreaterThan(OLD_KURTOSIS);
  });
});

describe("far rain has no block-rate lines", () => {
  test.each([100, 400, 800])(
    "%i m: 187.5 Hz grid, 375 Hz and its harmonics within 6 dB of the local floor",
    (m) => {
      const body = at(m).body;
      expect(blockGridLines(body)).toBeLessThanOrEqual(6);
      for (const { hz, db } of blockLines(body, RATE))
        expect(db, `${hz} Hz`).toBeLessThanOrEqual(6);
    },
  );
});

describe("far rain stereo", () => {
  test("400 m: L/R correlation 2-8 kHz in (-0.1, 0.45), 250 Hz below 0.9", () => {
    const { stereo } = at(400);
    for (const band of stereo.filter((b) =>
      [2000, 4000, 8000].includes(b.center),
    )) {
      expect(band.correlation, `${band.center} Hz`).toBeLessThan(0.45);
      expect(band.correlation, `${band.center} Hz`).toBeGreaterThan(-0.1);
    }
    const low = stereo.find((b) => b.center === 250);
    expect(low?.correlation).toBeLessThan(0.9);
  });

  test.each([2, 10, 25, 50, 100, 200, 400, 800])(
    "%i m: mid/side between -8 and -2 dB",
    (m) => {
      const { msDb } = at(m);
      expect(msDb).toBeGreaterThan(-8);
      expect(msDb).toBeLessThan(-2);
    },
  );
});

describe("far rain level law", () => {
  const distances = [25, 50, 100, 200, 400, 800];

  test("level never increases and brightness decreases with distance", () => {
    for (let i = 1; i < distances.length; i++) {
      const near = at(distances[i - 1]),
        far = at(distances[i]);
      expect(far.rmsDb, `${distances[i]} m`).toBeLessThanOrEqual(
        near.rmsDb + 0.3,
      );
      expect(far.octaveCentroid, `${distances[i]} m`).toBeLessThan(
        near.octaveCentroid,
      );
    }
  });

  test("tilt 8 kHz vs 500 Hz relative to 25 m is close to the air-absorption target", () => {
    const tilt = (m: number) =>
      at(m).octaveDb[5] -
      at(m).octaveDb[1] -
      (at(25).octaveDb[5] - at(25).octaveDb[1]);
    // targets -10/-18/-30 dB, tolerance 3 dB
    expect(Math.abs(tilt(200) + 10)).toBeLessThan(3);
    expect(Math.abs(tilt(400) + 18)).toBeLessThan(3);
    expect(Math.abs(tilt(800) + 30)).toBeLessThan(3);
  });

  test("finite output with peak below -1 dBFS at 25..800 m", () => {
    for (const m of distances) {
      expect(at(m).bad).toBe(0);
      expect(at(m).peakDb, `${m} m`).toBeLessThan(-1);
    }
  });

  test.each(["drizzle-leaves", "tent-downpour"])(
    "%s at 800 m is finite and below -1 dBFS",
    (name) => {
      const { left, right } = render(sceneAt(800, name), 6);
      let peak = 0;
      for (let i = 0; i < left.length; i++) {
        expect(Number.isFinite(left[i]) && Number.isFinite(right[i])).toBe(
          true,
        );
        peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
      }
      expect(20 * Math.log10(peak)).toBeLessThan(-1);
    },
  );

  test("same seed gives identical samples at 800 m, another seed does not", () => {
    const a = render(sceneAt(800), 3),
      b = render(sceneAt(800), 3);
    expect(Buffer.from(a.left.buffer).equals(Buffer.from(b.left.buffer))).toBe(
      true,
    );
    expect(
      Buffer.from(a.right.buffer).equals(Buffer.from(b.right.buffer)),
    ).toBe(true);
    const other = sceneAt(800);
    other.seed = 2;
    expect(
      Buffer.from(render(other, 3).left.buffer).equals(
        Buffer.from(a.left.buffer),
      ),
    ).toBe(false);
  });
});

describe("near distances are unchanged", () => {
  // 'recorded from master before the far-rain model' (rms dB, octave centroid Hz).
  const recorded: [string, number, number, number][] = [
    ["default", 2, -19.2, 3780],
    ["default", 10, -21.1, 3684],
    ["default", 25, -22.8, 3426],
    ["default", 50, -24.2, 3002],
    ["drizzle-leaves", 2, -22.8, 3511],
    ["drizzle-leaves", 25, -26.7, 3222],
    ["drizzle-leaves", 50, -28.1, 2868],
  ];
  test.each(recorded)("%s at %i m", (name, m, rms, centroid) => {
    const now = at(m, name);
    expect(Math.abs(now.rmsDb - rms)).toBeLessThanOrEqual(1);
    expect(Math.abs(now.octaveCentroid / centroid - 1)).toBeLessThanOrEqual(
      0.1,
    );
  });
});

describe("wind at distance", () => {
  // Default wind (rustle 0.3), wind solo, 20 s. On master the 8-20 kHz rustle bursts reached
  // -50.8 dB frame power at every distance (p99 -59.5 dB), about 1.6 bursts per second above -70 dB.
  const windSolo = (m: number) => {
    const { left, right } = render(sceneAt(m), 20, { solo: "wind" });
    return mono(left, right).subarray(SKIP);
  };
  const rms = (x: Float32Array) =>
    10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length + 1e-30);
  const highFrames = (x: Float32Array) => {
    const band = bandpass(x, 8000, 20000);
    const frame = 48; // 1 ms
    const power: number[] = [];
    for (let i = 0; i + frame <= band.length; i += frame) {
      let sum = 0;
      for (let n = 0; n < frame; n++) sum += band[i + n] ** 2;
      power.push(10 * Math.log10(sum / frame + 1e-30));
    }
    return power;
  };
  const far = windSolo(800),
    near = windSolo(25);

  test("800 m: no 8-20 kHz clicks above -70 dB (< 0.2 per second), p99 at least 20 dB below 25 m", () => {
    const power = highFrames(far);
    let clicks = 0;
    for (let i = 0; i < power.length; i++)
      if (power[i] > -70 && !(i > 0 && power[i - 1] > -70)) clicks++;
    expect(clicks / (far.length / RATE)).toBeLessThan(0.2);
    const p99 = (x: number[]) =>
      [...x].sort((a, b) => a - b)[Math.floor(x.length * 0.99)];
    expect(p99(power)).toBeLessThan(p99(highFrames(near)) - 20);
  });

  test("wind is quieter at 800 m than at 25 m", () => {
    expect(rms(far)).toBeLessThan(rms(near) - 3);
  });
});

describe("far rain CPU", () => {
  const BLOCK_MS = (128 / RATE) * 1000;

  function blockTimes(quality: Quality, distance: number, blocks: number) {
    const scene = sceneAt(2 * 400 ** distance);
    scene.rain.distance = distance;
    const engine = new Engine({ sampleRate: RATE, seed: 1, quality });
    engine.setScene(clampScene(scene), 0);
    const l = new Float32Array(128),
      r = new Float32Array(128);
    for (let i = 0; i < 400; i++) engine.render(l, r, 128);
    const times: number[] = [];
    for (let i = 0; i < blocks; i++) {
      const t = performance.now();
      engine.render(l, r, 128);
      times.push(performance.now() - t);
    }
    return times.sort((a, b) => a - b);
  }

  // The 99.5th percentile stands in for 'worst block': one GC pause or a busy host must not fail the run.
  test.each([0, 1, 2] as const)(
    "tier %i at max distance: slowest blocks stay under 25% of the block time",
    (quality) => {
      const times = blockTimes(quality, 1, 1500);
      expect(times[Math.floor(times.length * 0.995)]).toBeLessThan(
        0.25 * BLOCK_MS,
      );
    },
  );

  test.each([0, 1] as const)(
    "tier %i: median block cost at max distance <= 1.25x the cost at 0.25",
    (quality) => {
      const median = (d: number) => {
        const t = blockTimes(quality, d, 1500);
        return t[t.length >> 1];
      };
      let ratio = Number.POSITIVE_INFINITY;
      for (let i = 0; i < 3 && ratio > 1.25; i++)
        ratio = Math.min(ratio, median(1) / median(0.25));
      expect(ratio).toBeLessThanOrEqual(1.25);
    },
  );
});
