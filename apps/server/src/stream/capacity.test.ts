// Cost-weighted admission, v2 stream events and the real fire render path.
import { afterEach, expect, test } from "bun:test";
import {
  type AnyScene,
  createDefaultScene,
  FIRE_COST,
  listPresets,
  type Mix,
  renderCost,
  upgradeAnyScene,
} from "@hold-please/scene";
import { BroadcastRegistry } from "./broadcast";
import { sceneEvents } from "./events";
import { SAMPLE_RATE, SceneRenderer, TICK_FRAMES } from "./renderer";

const rainV1 = createDefaultScene(7);
const preset = (id: string) => {
  const entry = listPresets().find((p) => p.id === id);
  if (!entry) throw new Error(id);
  return upgradeAnyScene(entry.scene);
};
const hearth = preset("fire/wood-hearth");
const layered = preset("mix/hearth-rain");
const layer = (mix: Mix, type: string) => {
  const found = mix.layers.find((l) => l.type === type);
  if (!found) throw new Error(type);
  return found;
};
const withLayers = (
  mix: Mix,
  patch: Record<string, Record<string, unknown>>,
): Mix => ({
  ...mix,
  layers: mix.layers.map((l) => ({ ...l, ...patch[l.type] })) as Mix["layers"],
});
const rainV2: Mix = {
  ...layered,
  layers: layered.layers.filter((l) => l.type === "rain"),
};
rainV2.layers = [{ ...layer(rainV2, "rain"), gain: 0.1 }] as Mix["layers"];
const fireOnly: Mix = { ...hearth };
const mutedFire = withLayers(layered, { fire: { mute: true } });
const mutedAll = withLayers(layered, {
  fire: { mute: true },
  rain: { mute: true },
});
const soloFire = withLayers(layered, { fire: { solo: true } });

const registries: BroadcastRegistry[] = [];
afterEach(() => {
  for (const registry of registries.splice(0)) registry.stop();
});

function fixture(options: { maxRenders?: number; maxRenderUnits?: number }) {
  let ms = 0;
  const timers = new Set<() => void>();
  const registry = new BroadcastRegistry({
    maxRenders: 10,
    maxListeners: 50,
    clock: {
      now: () => ms,
      every(_interval, callback) {
        timers.add(callback);
        return () => timers.delete(callback);
      },
    },
    renderer: async () => ({
      render: () => new Uint8Array(),
      close: () => new Uint8Array(),
    }),
    ...options,
  });
  registries.push(registry);
  let n = 0;
  const join = (scene: AnyScene, id = `s${n++}`) => {
    const controller = new AbortController();
    return registry
      .subscribe({
        id,
        scene,
        seed: scene.seed,
        t: 0,
        ip: `ip${n}`,
        signal: controller.signal,
      })
      .then((stream) => ({ stream, controller, id }));
  };
  return {
    registry,
    join,
    advance(delta: number) {
      ms += delta;
      for (const callback of timers) callback();
    },
  };
}

test("renderCost: rain 1, fire FIRE_COST, layered sum, muted layers 0", () => {
  expect(renderCost(rainV2)).toBe(1);
  expect(renderCost(fireOnly)).toBe(FIRE_COST);
  expect(renderCost(layered)).toBe(1 + FIRE_COST);
  expect(renderCost(mutedFire)).toBe(1);
  expect(renderCost(soloFire)).toBe(FIRE_COST);
  expect(renderCost(mutedAll)).toBe(0);
  expect(FIRE_COST).toBeLessThanOrEqual(1);
});

test("MAX_RENDER_UNITS unset: MAX_RENDERS counts rain streams exactly as before", async () => {
  const f = fixture({ maxRenders: 2 });
  await f.join(rainV1);
  await f.join(rainV2);
  expect(f.registry.renderUnits).toBe(2);
  for (const scene of [rainV1, rainV2])
    await expect(f.join(scene)).rejects.toMatchObject({
      status: 503,
      code: "at_capacity",
      retryAfter: 30,
    });
});

test("v2 rain-only costs one unit and gets the same 503 as v1", async () => {
  const f = fixture({ maxRenders: 1 });
  await f.join(rainV2);
  await expect(f.join(rainV1)).rejects.toMatchObject({
    status: 503,
    code: "at_capacity",
    retryAfter: 30,
  });
});

test("admits up to the limit and rejects the join that would pass it", async () => {
  const f = fixture({ maxRenderUnits: 2 + FIRE_COST });
  await f.join(layered, "a"); // 1 + FIRE_COST
  await f.join(rainV1, "b"); // 1
  expect(f.registry.renderUnits).toBeCloseTo(2 + FIRE_COST, 9);
  await expect(f.join(fireOnly, "c")).rejects.toMatchObject({
    status: 503,
    retryAfter: 30,
  });
  expect(f.registry.renders).toBe(2);
});

test("fire and layered loads against a limit", async () => {
  const f = fixture({ maxRenderUnits: 1 + 2 * FIRE_COST });
  await f.join(fireOnly, "a");
  await f.join(layered, "b"); // total 1 + 2 FIRE_COST: exactly at the limit
  await expect(f.join(fireOnly, "c")).rejects.toMatchObject({
    code: "at_capacity",
  });
  await expect(f.join(rainV1, "d")).rejects.toMatchObject({
    code: "at_capacity",
  });
});

test("a muted fire layer is not charged and a silent mix pays only the floor", async () => {
  const f = fixture({ maxRenderUnits: 1 });
  await f.join(mutedFire);
  expect(f.registry.renderUnits).toBe(1);
  const g = fixture({ maxRenderUnits: 1 });
  await g.join(mutedAll, "a");
  expect(g.registry.renderUnits).toBeGreaterThan(0);
  expect(g.registry.renderUnits).toBeLessThan(1);
});

test("an identical mix shares one render and joining it costs nothing", async () => {
  const f = fixture({ maxRenderUnits: renderCost(layered) });
  await f.join(layered, "same");
  await f.join(layered, "same");
  await f.join(layered, "same");
  expect(f.registry.renders).toBe(1);
  expect(f.registry.renderUnits).toBe(renderCost(layered));
  await expect(f.join(layered, "other")).rejects.toMatchObject({
    status: 503,
  });
});

test("cost is released when the broadcast stops", async () => {
  const f = fixture({ maxRenderUnits: renderCost(layered) });
  const first = await f.join(layered, "a");
  await expect(f.join(layered, "b")).rejects.toMatchObject({ status: 503 });
  first.controller.abort();
  f.advance(30_000);
  expect(f.registry.renderUnits).toBe(0);
  expect(f.registry.renders).toBe(0);
  await f.join(layered, "b");
  expect(f.registry.renderUnits).toBe(renderCost(layered));
});

test("events: rain chunks always, fire chunks only for an audible fire layer", () => {
  const kinds = (scene: AnyScene, from: number, to: number, start = from) => {
    const seen: { kind: string; t0: number }[] = [];
    sceneEvents(scene, start).feed(from, to, {
      pushTimeline: (c) => seen.push({ kind: "rain", t0: c.t0 }),
      pushFireTimeline: (c) => seen.push({ kind: "fire", t0: c.t0 }),
    });
    return seen;
  };
  expect(kinds(rainV1, 0, 1).map((c) => c.kind)).toEqual(["rain"]);
  expect(kinds(rainV2, 0, 1).map((c) => c.kind)).toEqual(["rain"]);
  expect(kinds(mutedFire, 0, 1).map((c) => c.kind)).toEqual(["rain"]);
  expect(kinds(fireOnly, 0, 1).map((c) => c.kind)).toEqual(["rain", "fire"]);
  expect(kinds(layered, 0, 1).map((c) => c.kind)).toEqual(["rain", "fire"]);
  // Mid-run join: chunks start on the 300 s grid below the join time.
  const joined = kinds(fireOnly, 912, 913);
  expect(joined.every((c) => c.t0 % 300 === 0 && c.t0 <= 912)).toBe(true);
  expect(joined.find((c) => c.kind === "fire")?.t0).toBe(900);
});

function renderSeconds(scene: AnyScene, seconds: number, start = 0) {
  const renderer = new SceneRenderer(scene, start);
  let peak = 0;
  let energy = 0;
  let bad = 0;
  const began = performance.now();
  for (let i = 0; i < seconds * 10; i++)
    renderer.render(TICK_FRAMES, (l, r) => {
      for (let n = 0; n < l.length; n++) {
        for (const x of [l[n], r[n]]) {
          if (!Number.isFinite(x)) bad++;
          peak = Math.max(peak, Math.abs(x));
          energy += x * x;
        }
      }
    });
  return {
    bad,
    peakDb: 20 * Math.log10(peak),
    rmsDb: 10 * Math.log10(energy / (2 * seconds * SAMPLE_RATE)),
    wallPerAudio: (performance.now() - began) / (seconds * 1000),
  };
}

test("fire-only, layered and rain-only v2 streams render finite audio within budget", () => {
  const rainOnly = renderSeconds(rainV2, 5);
  for (const scene of [fireOnly, layered, rainV2]) {
    const result = renderSeconds(scene, 5, 912.5);
    expect(result.bad).toBe(0);
    expect(result.peakDb).toBeLessThan(-1);
    expect(result.rmsDb).toBeGreaterThan(-80);
    // Far below real time even on a slow CI box.
    expect(result.wallPerAudio).toBeLessThan(0.5);
  }
  expect(rainOnly.rmsDb).toBeGreaterThan(-80);
});

test("a fire layer changes the audio against the same mix with fire muted", () => {
  expect(renderSeconds(fireOnly, 3).rmsDb).not.toBe(
    renderSeconds(withLayers(fireOnly, { fire: { mute: true } }), 3).rmsDb,
  );
});
