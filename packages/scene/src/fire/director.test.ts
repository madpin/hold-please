// Fire director contract, timeline continuity, event rates and chunk goldens.
import { expect, test } from "bun:test";
import { sha256Hex } from "../canonical";
import { FIRE_DIRECTOR_VERSION, type FireTimelineChunk } from "./chunk";
import {
  FIRE_CHUNK_SECONDS,
  type FireDirectorSlice,
  fireDirector,
  fireSlice,
  fireSliceHash,
} from "./director";
import { FIRE_PARAMS } from "./params";
import { FIRE_PRESETS } from "./presets";

const params = FIRE_PRESETS["fire/wood-hearth"].layers[0].params;
const base = fireSlice(42, params);
const active: FireDirectorSlice = {
  ...base,
  housing: "sauna",
  poker: 1,
  kettle: 1,
  purr: 1,
  clock: 1,
  night: 1,
  collapse: 1,
};
const curves = ["burn", "heat", "mass", "gust", "draft"] as const;
function points(chunk: FireTimelineChunk, name: (typeof curves)[number]) {
  const values = chunk.curves[name];
  if (!values) throw new Error(`Missing ${name} curve`);
  return values;
}

test("only the declared slice fields enter the chunk identity", () => {
  const fields: Record<keyof FireDirectorSlice, number | string> = {
    seed: 1,
    mode: "steady",
    start: "embers",
    arcMin: 5,
    logs: 0,
    collapse: 0,
    sleepMin: 480,
    size: 1,
    logSize: 40,
    moisture: 1,
    housing: "sauna",
    poker: 1,
    kettle: 1,
    clock: 1,
    purr: 1,
    night: 1,
  };
  expect(Object.keys(base).sort()).toEqual(Object.keys(fields).sort());
  const digest = fireSliceHash(base);
  const reordered = Object.fromEntries(
    Object.entries(base).reverse(),
  ) as FireDirectorSlice;
  expect(fireSliceHash({ ...reordered, ...{ extra: true } })).toBe(digest);
  for (const [field, value] of Object.entries(fields)) {
    expect(fireSliceHash({ ...base, [field]: value })).not.toBe(digest);
  }
  const whole = fireDirector(base, 0, 300);
  for (const [group, definitions] of Object.entries(FIRE_PARAMS)) {
    for (const [field, definition] of Object.entries(definitions)) {
      if (field in fields && !(group === "room" && field === "size")) continue;
      const changed = structuredClone(params);
      const values = changed[group as keyof typeof params] as Record<
        string,
        number | string
      >;
      values[field] =
        definition.kind === "choice"
          ? values[field] === definition.values[0]
            ? definition.values[1]
            : definition.values[0]
          : values[field] === definition.min
            ? definition.max
            : definition.min;
      const slice = fireSlice(42, changed);
      expect(fireSliceHash(slice)).toBe(digest);
      expect(fireDirector(slice, 0, 300)).toEqual(whole);
    }
  }
});

test("chunk shape, grids, millisecond fields and half-open event order", () => {
  expect(FIRE_CHUNK_SECONDS).toBe(300);
  const chunk = fireDirector(active, -0.0001, 3600.1235);
  expect(chunk).toMatchObject({
    kind: "fire",
    v: 1,
    fv: FIRE_DIRECTOR_VERSION,
    t0: 0,
    t1: 3600.123,
    seed: 42,
    sliceHash: fireSliceHash(active),
  });
  expect(chunk).toEqual(fireDirector(active, -0.0001, 3600.1235));
  expect(JSON.parse(JSON.stringify(chunk))).toEqual(chunk);
  expect(fireDirector({ ...active, seed: 43 }, 0, 300).curves).not.toEqual(
    fireDirector(active, 0, 300).curves,
  );
  expect(Object.keys(chunk.curves).sort()).toEqual([...curves].sort());
  for (const name of curves) {
    const curve = points(chunk, name);
    expect(curve.length).toBe(3603);
    expect(
      curve.every(
        ([t, v], i) =>
          t === i - 1 &&
          !Object.is(t, -0) &&
          !Object.is(v, -0) &&
          v >= 0 &&
          v <= 1 &&
          Math.round(v * 200) / 200 === v,
      ),
    ).toBe(true);
  }
  chunk.events.forEach((event, i) => {
    expect(
      event.t >= chunk.t0 &&
        event.t < chunk.t1 &&
        (!i || event.t >= chunk.events[i - 1].t),
    ).toBe(true);
    for (const n of Object.values(event).flat()) {
      if (typeof n === "number")
        expect(
          Number.isFinite(n) &&
            !Object.is(n, -0) &&
            Math.round(n * 1000) / 1000 === n,
        ).toBe(true);
    }
    if (event.kind === "kettle") {
      const ranges = [
        [60, 150],
        [40, 120],
        [20, 60],
        [60, 120],
      ];
      expect(
        event.bout.every((n, i) => n >= ranges[i][0] && n <= ranges[i][1]),
      ).toBe(true);
    }
    if (event.kind === "purr")
      expect(event.dur >= 20 && event.dur <= 120).toBe(true);
    if (event.kind === "collapse")
      expect(event.strength >= 0.1 && event.strength <= 1).toBe(true);
    if (event.kind === "logAdded")
      expect(event.size).toBe(
        Math.round((1000 * (active.logSize - 4)) / 36) / 1000,
      );
  });
  for (const [from, dur] of [
    [NaN, 1],
    [0, Infinity],
    [Infinity, 0],
    [0, -1],
    [Number.MAX_VALUE, Number.MAX_VALUE],
  ]) {
    expect(() => fireDirector(base, from, dur)).toThrow(RangeError);
  }
});

function expectWindow(whole: FireTimelineChunk, part: FireTimelineChunk) {
  for (const name of curves) {
    expect(points(part, name)).toEqual(
      points(whole, name).filter(([t]) => t >= part.t0 - 1 && t <= part.t1 + 1),
    );
  }
  expect(part.events).toEqual(
    whole.events.filter(({ t }) => t >= part.t0 && t < part.t1),
  );
}

test("off-grid requests, adjacent chunks and hour seeks agree exactly", () => {
  for (const mode of ["tended", "steady", "sleep"] as const) {
    for (const start of ["kindle", "burning", "embers"] as const) {
      const slice = { ...active, mode, start };
      const whole = fireDirector(slice, 0, 600);
      const left = fireDirector(slice, 0, 300);
      const right = fireDirector(slice, 300, 300);
      expect([...left.events, ...right.events]).toEqual(whole.events);
      for (const part of [
        left,
        right,
        fireDirector(slice, 100, 200),
        fireDirector(slice, 19.435, 301.765),
        fireDirector(slice, 299.999, 0.008),
      ]) {
        expectWindow(whole, part);
      }
      expectWindow(
        fireDirector(slice, 0, 4200),
        fireDirector(slice, 3600, 300),
      );
    }
  }
});

test("burn and fuel mass stay continuous at lifecycle and phase boundaries", () => {
  let maxBurnStep = 0,
    maxMassStep = 0,
    maxBoundaryStep = 0;
  const slice = { ...active, arcMin: 5, start: "burning" as const };
  for (const seed of [1, 42, 99]) {
    const s = { ...slice, seed };
    const chunk = fireDirector(s, 0, 3600);
    for (const name of ["burn", "mass"] as const) {
      const values = points(chunk, name);
      for (let i = 1; i < values.length; i++) {
        const step = Math.abs(values[i][1] - values[i - 1][1]);
        if (name === "burn") maxBurnStep = Math.max(step, maxBurnStep);
        else maxMassStep = Math.max(step, maxMassStep);
        if (name === "burn" && (values[i][0] + 120) % 300 <= 1)
          maxBoundaryStep = Math.max(maxBoundaryStep, step);
      }
      for (const t of [180, 480, 780, 1080]) {
        // Moving the cycle period places the integer sample just either side of the opening.
        const near = (offset: number) =>
          points(fireDirector({ ...s, arcMin: 5 + offset }, t, 0), name)[1][1];
        expect(Math.abs(near(-1e-8) - near(1e-8))).toBeLessThanOrEqual(
          0.005001,
        );
      }
    }
  }
  // A 0.12 bound allows both a short poker bump and the growing flame.
  expect(maxBurnStep).toBeLessThan(0.12);
  expect(maxMassStep).toBeLessThan(0.05);
  console.info("Fire maximum 1 s steps", {
    maxBurnStep,
    maxBoundaryStep,
    maxMassStep,
  });
});

test("sleep reaches the ember floor monotonically for every timer length", () => {
  for (const seed of [1, 42, 9182]) {
    for (const sleepMin of [10, 60, 480]) {
      const t = sleepMin * 60;
      const chunk = fireDirector(
        { ...active, mode: "sleep", start: "kindle", seed, sleepMin },
        0,
        t + 60,
      );
      const burn = points(chunk, "burn");
      expect(burn[1][1]).toBeGreaterThanOrEqual(0.75);
      expect(burn.every(([, v], i) => !i || v <= burn[i - 1][1])).toBe(true);
      expect(burn.slice(t + 1).every(([, v]) => v === 0.08)).toBe(true);
      expect(
        chunk.events.filter((e) =>
          ["ignite", "logAdded", "poker"].includes(e.kind),
        ),
      ).toEqual([{ t: 0, kind: "ignite" }]);
    }
  }
});

test("foley gates preserve lifecycle relights and poker stirs raise burn smoothly", () => {
  const slice = {
    ...base,
    start: "kindle" as const,
    arcMin: 5,
    logs: 0,
    collapse: 0,
  };
  const dry = fireDirector(slice, 0, 7200);
  const wet = fireDirector({ ...slice, poker: 1 }, 0, 7200);
  expect(dry.events.filter((e) => e.t === 0)).toEqual([
    { t: 0, kind: "ignite" },
  ]);
  expect(
    dry.events.some((e) =>
      ["collapse", "steam", "kettle", "purr"].includes(e.kind),
    ),
  ).toBe(false);
  expect(dry.events.filter((e) => e.kind === "poker").length).toBeGreaterThan(
    0,
  );
  const stir = wet.events.find(
    (e) => e.kind === "poker" && e.t % 300 !== 0 && e.t < 7100,
  );
  if (!stir) throw new Error("Missing foley stir");
  const baseline = points(dry, "burn"),
    raised = points(wet, "burn");
  const diffs = raised
    .filter(([t]) => t >= stir.t && t <= stir.t + 30)
    .map(([t, v]) => v - baseline[t + 1][1]);
  expect(Math.max(...diffs)).toBeGreaterThan(0.025);
  const steady = fireDirector({ ...base, mode: "steady" }, 0, 3600);
  expect(
    steady.events.some((e) => e.kind === "logAdded" || e.kind === "poker"),
  ).toBe(false);
});

test("twenty seeds over six hours follow the event hazards and bout rates", () => {
  const seconds = 6 * 3600,
    seeds = 20,
    cycles = seconds / 600;
  const counts = {
    logAdded: 0,
    relight: 0,
    ignite: 0,
    collapse: 0,
    poker: 0,
    kettle: 0,
    purr: 0,
    steam: 0,
    flare: 0,
  };
  let crossings = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const slice = {
      ...active,
      seed,
      arcMin: 10,
      poker: 0.5,
      start: "kindle" as const,
    };
    const chunk = fireDirector(slice, 0, seconds + 20);
    const gust = points(chunk, "gust");
    const flares = new Map<number, { dur: number; strength: number }>();
    for (let i = 1; i <= seconds; i++) {
      const [t, value] = gust[i];
      if (gust[i - 1][1] >= 0.8 || value < 0.8) continue;
      let peak = value,
        dur = 0;
      while (dur < 20 && gust[i + dur][1] >= 0.8) {
        peak = Math.max(peak, gust[i + dur][1]);
        dur++;
      }
      flares.set(t, { dur, strength: Math.round((peak - 0.8) * 1000) / 1000 });
    }
    crossings += flares.size;
    for (const e of chunk.events) {
      if (e.t >= seconds) continue;
      if (e.kind === "poker" && e.t % 600 === 0) counts.relight++;
      else counts[e.kind]++;
      if ((e.kind === "poker" && e.t % 600 !== 0) || e.kind === "kettle") {
        expect(e.t % 600).toBeLessThan(540);
      }
      if (e.kind === "flare") {
        expect(flares.get(e.t)).toEqual({ strength: e.strength, dur: e.dur });
        flares.delete(e.t);
      }
    }
    expect(flares.size).toBe(0);
  }
  const time = seconds * seeds;
  const expected = {
    logAdded: seeds * (cycles - 1) * 0.65,
    relight: seeds * (cycles - 1) * 0.35,
    ignite: seeds,
    collapse: time * (0.8 / 900 + 0.2 / 60),
    poker: (time * 0.9) / (7 * 60),
    kettle: (time * 0.9) / (11.5 * 60),
    purr: time / (8.5 * 60),
    steam: time / (5.5 * 60),
    flare: crossings,
  };
  const ratios = Object.fromEntries(
    Object.entries(expected).map(([kind, n]) => [
      kind,
      counts[kind as keyof typeof counts] / n,
    ]),
  );
  console.info("Fire event rates", {
    counts,
    ratios,
    flaresPerTenMinutes: (counts.flare * 600) / time,
  });
  for (const ratio of Object.values(ratios))
    expect(Math.abs(ratio - 1)).toBeLessThanOrEqual(0.2);
  expect((counts.flare * 600) / time).toBeGreaterThanOrEqual(0.5);
  expect((counts.flare * 600) / time).toBeLessThanOrEqual(6);
}, 30000);

test("300 s chunk medians meet the director budget at both seek positions", () => {
  const median = (t: number) => {
    for (let i = 0; i < 30; i++) fireDirector(active, t, 300);
    const durations = Array.from({ length: 51 }, () => {
      const start = Bun.nanoseconds();
      fireDirector(active, t, 300);
      return (Bun.nanoseconds() - start) / 1e6;
    });
    return durations.sort((a, b) => a - b)[25];
  };
  const medians = [median(0), median(3600)];
  console.info("Fire 300 s chunk median ms", medians);
  // Shared runners can be descheduled during an individual chunk.
  for (const ms of medians)
    expect(ms).toBeLessThanOrEqual(process.env.CI ? 8 : 2);
});

const goldenSlices: FireDirectorSlice[] = [
  { ...base, start: "kindle" },
  { ...base, start: "embers", logs: 0 },
  { ...base, mode: "steady" },
  { ...base, mode: "sleep", sleepMin: 60 },
  active,
  { ...base, arcMin: 5, start: "embers", size: 1 },
];
test("six fire slices retain their initial and hour-seek hashes", () => {
  const hashes = goldenSlices.map((s) =>
    [0, 3600].map((t) => sha256Hex(JSON.stringify(fireDirector(s, t, 300)))),
  );
  expect(hashes).toEqual([
    [
      "a7bfa9984a7240519caa2665758d4176ccbf877e7193b46c5b877ccd22fd4fbf",
      "a0251892b5d950c5af50b5e6d5c9f3d27eb1e35c68ae4a0b3210e5b0647cc06b",
    ],
    [
      "d8f1d4a8ccb3df235cb731506e205411fdbbabb5c425210af50160857f828eb2",
      "c1da2dffabc083d541a77d5d620d0492ed8f2208725d1e40a64475432f8790ad",
    ],
    [
      "b038f25778516abcba8397cefbbe41f47b24f6e580e0827b4d300e95c5acba6c",
      "0b60cd0767cbc8c66431e77c25f424898d2f28c16ade0db28b561e270e3d3a7f",
    ],
    [
      "edc3c7e0e4e322c47c91bd2d3df2e41c7a4df0a0864f8c63be8bbe2c4404643e",
      "08fe288f6b310646ecbca99f2c4bcab7037ec10be8861627a89243325f2c29a5",
    ],
    [
      "0bf8000f5cb9dcdc4fca3dc1ca7bb61893dd42305963d2bb618773aba69bbf98",
      "e752ca08e1f27c96810d297aaac6aca52bb1c1c6de65a8d2e3e3a8a72ac72b93",
    ],
    [
      "b5b3164f31066907065d96427a35ce1329919688cf1402d410b70cdfccf90d8e",
      "fb4b06f1de39617446d9bae3084bccc29a4f4b8160ba0b60a5b6ebeb6104d06a",
    ],
  ]);
});

test("millisecond rounding keeps cycle openings in exactly one adjacent chunk", () => {
  const slice = {
    ...base,
    arcMin: 300.9996 / 60,
    start: "kindle" as const,
    logs: 1,
  };
  const whole = fireDirector(slice, 0, 303);
  const left = fireDirector(slice, 0, 301);
  const right = fireDirector(slice, 301, 2);
  expect([...left.events, ...right.events]).toEqual(whole.events);
  expect(right.events.some((e) => e.t === 301 && e.kind === "logAdded")).toBe(
    true,
  );
});
