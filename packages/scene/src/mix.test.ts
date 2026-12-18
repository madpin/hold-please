// Tests for mix validation, v1 compatibility, and canonical size.
import { expect, test } from "bun:test";
import { PRESETS } from "../presets";
import { canonicalSceneJSON, sha256Hex } from "./canonical";
import { FIRE_COST } from "./fire/cost";
import { FIRE_PARAMS } from "./fire/params";
import { LAYER_TYPES, MAX_LAYERS } from "./layers";
import {
  canonicalMixJSON,
  clampMix,
  composeMix,
  hashMix,
  liftV1,
  lowerToV1,
  MixSchema,
  renderCost,
  splitMix,
  upgradeAnyScene,
} from "./mix";
import { createDefaultScene, upgradeScene } from "./model";
import { PARAMS, type Parameter } from "./params";

const fixtures = new URL("../../../tests/fixtures/scenes/", import.meta.url);

async function fixtureText(file: string): Promise<string> {
  return Bun.file(new URL(file, fixtures)).text();
}

test("all F0b scenes and current rain presets retain their v1 canonical JSON and hashes", async () => {
  const { _raw, ...records } = (await Bun.file(
    new URL("hashes.json", fixtures),
  ).json()) as {
    _raw: Record<string, string>;
  } & Record<string, { hash: string; bytes: number }>;
  for (const [file, { hash, bytes }] of Object.entries(records)) {
    const json = (await fixtureText(file)).trimEnd();
    const scene = upgradeScene(json);
    const mix = upgradeAnyScene(json);
    expect(mix).toEqual(liftV1(scene));
    expect(lowerToV1(mix)).toEqual(scene);
    expect(canonicalMixJSON(scene)).toBe(canonicalSceneJSON(scene));
    expect(canonicalMixJSON(mix)).toBe(json);
    expect(hashMix(mix)).toBe(hash);
    expect(Buffer.byteLength(canonicalMixJSON(mix))).toBe(bytes);
  }
  for (const [raw, canonical] of Object.entries(_raw)) {
    expect(canonicalMixJSON(upgradeAnyScene(await fixtureText(raw)))).toBe(
      (await fixtureText(canonical)).trimEnd(),
    );
  }
  expect(Object.keys(PRESETS)).toHaveLength(9);
  for (const [id, scene] of Object.entries(PRESETS)) {
    const file = `${id}.json`;
    expect(lowerToV1(liftV1(scene))).toEqual(scene);
    expect(canonicalMixJSON(liftV1(scene))).toBe(canonicalSceneJSON(scene));
    expect(canonicalMixJSON(scene)).toBe((await fixtureText(file)).trimEnd());
    expect(hashMix(liftV1(scene))).toBe(records[file]?.hash);
  }
});

test("strict v2 validation fills defaults and rejects invalid layers and unknown fields", () => {
  expect(Object.keys(LAYER_TYPES)).toEqual(["rain", "fire"]);
  expect(MAX_LAYERS).toEqual({ rain: 1, fire: 1 });
  expect(PARAMS.env.space.values).toEqual([
    "auto",
    "field",
    "street",
    "forest",
    "room",
    "car",
    "none",
  ]);

  const fire = { type: "fire" };
  const mix = MixSchema.parse({ v: 2, layers: [fire] });
  expect(mix.layers[0]).toMatchObject({
    type: "fire",
    gain: 0,
    mute: false,
    solo: false,
    params: {
      fire: { intensity: 0.6 },
      fuel: { species: "mixed", moisture: 0.15 },
    },
  });
  expect(mix.shared).toMatchObject({
    env: { space: "auto" },
    director: { evolution: "random", loop: true },
  });

  for (const invalid of [
    { v: 2, layers: [fire, fire] },
    { v: 2, layers: [{ type: "snow" }] },
    { v: 2, layers: [{ ...fire, gain: -25 }] },
    { v: 2, layers: [{ ...fire, params: { fuel: { gas: 1, coal: 1 } } }] },
    { v: 2, layers: [{ ...fire, params: { fire: { stray: 0 } } }] },
    { v: 2, shared: { env: { space: "cabin" } } },
    { v: 2, shared: { rain: {} } },
    { v: 2, stray: true },
  ]) {
    expect(MixSchema.safeParse(invalid).success).toBe(false);
  }
});

test("clamps malformed input, keeps the first layer of each type, and is idempotent", () => {
  const input = {
    v: 2,
    name: `  雨\u0000${"火".repeat(75)}  `,
    seed: 2 ** 32,
    shared: {
      env: { space: "bad", temperature: -100, extra: true },
      director: { loop: "false" },
    },
    extra: true,
    layers: [
      { type: "snow" },
      {
        type: "fire",
        gain: -30,
        mute: "false",
        solo: true,
        params: {
          fuel: { gas: 3, coal: 0.75, electric: 0.5, species: "bad" },
          fire: { distance: 0, stray: 0 },
        },
      },
      { type: "fire", gain: 3, mute: true },
      { type: "rain", gain: 8, params: { rain: { intensity: 4 } } },
      { type: "rain", gain: 0 },
    ],
  };
  const mix = clampMix(input);
  const [fire, rain] = mix.layers;
  expect(mix.name).toBe(`雨${"火".repeat(59)}`);
  expect(mix.seed).toBe(0xffff_ffff);
  expect(mix.shared.env).toEqual({
    listener: "open",
    space: "auto",
    temperature: -10,
    reverb: 0.5,
  });
  expect(mix.shared.director.loop).toBe(true);
  expect(mix).not.toHaveProperty("extra");
  expect(fire).toMatchObject({
    type: "fire",
    gain: -24,
    mute: false,
    solo: true,
    params: {
      fire: { distance: 0.3 },
      fuel: {
        species: "mixed",
        gas: 1 / 2.25,
        coal: 0.75 / 2.25,
        electric: 0.5 / 2.25,
      },
    },
  });
  if (fire?.type !== "fire") throw new Error("Expected the first fire layer");
  expect(fire.params.fire).not.toHaveProperty("stray");
  expect(rain).toMatchObject({
    type: "rain",
    gain: 6,
    params: { rain: { intensity: 1 } },
  });
  expect(mix.layers).toHaveLength(2);
  expect(clampMix(mix)).toEqual(mix);
  expect(upgradeAnyScene(input)).toEqual(mix);
  expect(clampMix(null)).toEqual(clampMix({}));
  expect(clampMix(undefined)).toEqual(clampMix({}));
});

test("fuel scaling stays idempotent when rounded components would sum above one", () => {
  const mix = clampMix({
    layers: [
      {
        type: "fire",
        params: { fuel: { gas: 0.01, coal: 0.11, electric: 0.97 } },
      },
    ],
  });
  const [fire] = mix.layers;
  if (fire?.type !== "fire") throw new Error("Expected a fire layer");
  const { gas, coal, electric } = fire.params.fuel;
  expect(gas + coal + electric).toBeLessThanOrEqual(1);
  expect(gas).toBeCloseTo(0.01 / 1.09);
  expect(coal).toBeCloseTo(0.11 / 1.09);
  expect(electric).toBeCloseTo(0.97 / 1.09);
  expect(clampMix(mix)).toEqual(mix);
});

test("version routing keeps the old upgrader v1-only", () => {
  for (const input of [{ seed: 7 }, { v: 0, seed: 7 }, { v: 1, seed: 7 }]) {
    expect(upgradeAnyScene(input)).toEqual(liftV1(upgradeScene(input)));
  }
  const input = { v: 2, seed: 7, layers: [{ type: "rain" }] };
  expect(upgradeAnyScene(JSON.stringify(input))).toEqual(
    MixSchema.parse(input),
  );
  expect(() => upgradeScene(input)).toThrow("Unsupported scene schema version");
  expect(() => upgradeAnyScene({ v: 3 })).toThrow(
    "Unsupported scene schema version",
  );
  expect(() => upgradeAnyScene('{"v":"2"}')).toThrow(
    "Unsupported scene schema version",
  );
});

test("lowering requires exactly one unity rain layer", () => {
  const scene = createDefaultScene(7);
  const rain = liftV1(scene);
  for (const metadata of [{ gain: -1 }, { mute: true }, { solo: true }]) {
    expect(
      lowerToV1(
        MixSchema.parse({ ...rain, layers: [{ type: "rain", ...metadata }] }),
      ),
    ).toBeNull();
  }
  for (const layers of [
    [...rain.layers, { type: "fire", mute: true }],
    [{ type: "fire" }],
    [],
  ]) {
    expect(lowerToV1(MixSchema.parse({ ...rain, layers }))).toBeNull();
  }
  expect(lowerToV1(rain)).toEqual(scene);
});

test("compose and split round trip v1, two-layer, fire-only, and empty mixes", () => {
  const base = PRESETS["window-storm"];
  const [fire] = MixSchema.parse({
    v: 2,
    layers: [{ type: "fire", gain: -2 }],
  }).layers;
  if (fire?.type !== "fire") throw new Error("Expected a fire layer");
  const original = [
    base,
    composeMix(base, { rain: { gain: -3, mute: true, solo: false }, fire }),
    composeMix(base, { rain: null, fire }),
    composeMix(base, { rain: null, fire: null }),
  ];
  expect(original.map(({ v }) => v)).toEqual([1, 2, 2, 2]);
  for (const scene of original) {
    const { base, layers } = splitMix(scene);
    expect(composeMix(base, layers)).toEqual(scene);
  }
  expect(splitMix(original[2] ?? base).base.rain).toEqual(
    createDefaultScene(base.seed).rain,
  );
});

test("canonical v2 sorts keys and layers and retains its identity", () => {
  const mix = MixSchema.parse({
    v: 2,
    seed: 7,
    layers: [{ type: "fire" }, { type: "rain" }],
    shared: { env: { listener: "indoors", temperature: 4 } },
  });
  const reordered = {
    layers: [...mix.layers].reverse(),
    shared: {
      ...mix.shared,
      env: {
        temperature: 4,
        reverb: 0.5,
        space: "auto" as const,
        listener: "indoors" as const,
      },
    },
    seed: mix.seed,
    name: mix.name,
    v: mix.v,
  };
  const canonical = canonicalMixJSON(mix);
  expect(JSON.parse(canonical).v).toBe(2);
  expect(
    JSON.parse(canonical).layers.map(({ type }: { type: string }) => type),
  ).toEqual(["rain", "fire"]);
  expect(mix.layers[0]?.type).toBe("fire");
  expect(canonicalMixJSON(reordered)).toBe(canonical);
  expect(hashMix(reordered)).toBe(sha256Hex(canonical));
  expect(hashMix({ ...mix, name: "Other" })).not.toBe(hashMix(mix));
  expect(hashMix({ ...mix, seed: 8 })).not.toBe(hashMix(mix));
});

test("render cost counts audible layers and honors solo even when muted", () => {
  const rain = { type: "rain" };
  const fire = { type: "fire" };
  const cost = (...layers: object[]) =>
    renderCost(MixSchema.parse({ v: 2, layers }));
  expect(cost()).toBe(0);
  expect(cost(rain)).toBe(1);
  expect(cost(fire)).toBe(FIRE_COST);
  expect(cost(rain, fire)).toBe(1 + FIRE_COST);
  expect(cost(rain, { ...fire, mute: true })).toBe(1);
  expect(cost(rain, { ...fire, solo: true })).toBe(FIRE_COST);
  expect(cost({ ...rain, solo: true }, { ...fire, solo: true })).toBe(
    1 + FIRE_COST,
  );
  expect(cost(rain, { ...fire, mute: true, solo: true })).toBe(0);
});

function widestValue(param: Parameter): number | string | boolean {
  switch (param.kind) {
    case "boolean":
      return false;
    case "choice":
      return param.values.reduce((a, b) => (a.length >= b.length ? a : b));
    case "number": {
      if (param.integer) return param.max;
      const candidates = [
        param.min,
        param.max,
        ...Array.from(
          { length: 32 },
          (_, index) =>
            param.min +
            index * Number.EPSILON * Math.max(1, Math.abs(param.min)),
        ),
        0.5000000000000001,
        -0.0000010000000000000002,
        0.0000010000000000000002,
        -1.2345678901234567,
        1.2345678901234567,
      ].filter((value) => value >= param.min && value <= param.max);
      return candidates.reduce((a, b) =>
        String(a).length >= String(b).length ? a : b,
      );
    }
  }
}

function widestGroups(groups: Record<string, Record<string, Parameter>>) {
  return Object.fromEntries(
    Object.entries(groups).map(([group, params]) => [
      group,
      Object.fromEntries(
        Object.entries(params).map(([key, param]) => [key, widestValue(param)]),
      ),
    ]),
  );
}

test("worst-case mix stays within the 6144-byte canonical size budget", () => {
  const { seed, rain, surfaces, thunder, ...shared } = PARAMS;
  const gain = -0.0000010000000000000002;
  const mix = MixSchema.parse({
    v: 2,
    name: "焰".repeat(60),
    seed: widestValue(seed),
    shared: widestGroups(shared),
    layers: [
      { type: "rain", gain, params: widestGroups({ rain, surfaces, thunder }) },
      { type: "fire", gain, params: widestGroups(FIRE_PARAMS) },
    ],
  });
  const bytes = Buffer.byteLength(canonicalMixJSON(mix));
  console.info(`Worst-case canonical mix: ${bytes} bytes`);
  expect(bytes).toBeLessThanOrEqual(6144);
});
