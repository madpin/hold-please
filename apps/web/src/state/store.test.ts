import { expect, test } from "bun:test";
import { MIX_PRESETS, PRESETS } from "@hold-please/scene";
import { FIRE_DROPPED, RAIN_ONLY } from "./layers";

const data = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  },
});
const hearth = MIX_PRESETS["mix/hearth-rain"];
data.set(
  "hp.v1.scene2",
  JSON.stringify({ v: 1, data: { scene: hearth, preset: "mix/hearth-rain" } }),
);
const stored = () => {
  const raw = data.get("hp.v1.scene2");
  return raw ? JSON.parse(raw).data : undefined;
};

// A query string gives this file its own store instance even when another
// test file imported the module first with different storage.
const isolated = "./store?isolated";
const store: typeof import("./store") = await import(isolated);
const { player } = store;

function respond(body: object) {
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    return new Response(JSON.stringify(body));
  }) as unknown as typeof fetch;
  return { fetchImpl, calls: () => calls };
}

test("a stored fire mix waits for capabilities, hidden from rain", () => {
  const s = player.getState();
  expect(s.layers).toEqual(RAIN_ONLY);
  expect(s.stash?.layers.fire?.type).toBe("fire");
  expect(s.capabilitiesReady).toBe(false);
  expect(store.currentMix(s).v).toBe(1);
  player.setState({ begun: true });
  expect(stored().scene.layers).toHaveLength(2);
  expect(stored().preset).toBe("mix/hearth-rain");
  expect(data.has("hp.v1.scene")).toBe(false);
});

test("fire off: notice, one fetch, storage kept until an edit", async () => {
  const off = respond({ fire: false, layers: ["rain"], sceneVersions: [1] });
  const first = store.loadCapabilities(off.fetchImpl);
  expect(store.loadCapabilities(off.fetchImpl)).toBe(first);
  await first;
  expect(off.calls()).toBe(1);
  const s = player.getState();
  expect(s.notice).toBe(FIRE_DROPPED);
  expect(s.stash).toBeNull();
  expect(store.fireAvailable(s)).toBe(false);
  player.setState({ begun: false });
  player.setState({ begun: true });
  expect(stored().scene.layers).toHaveLength(2);
  expect(store.addLayer("fire")).toBe(false);
  expect(store.loadPreset("fire/gas-log")).toBe(false);
  expect(store.setParam("rain.intensity", 0.3)).toBe(true);
  expect(data.has("hp.v1.scene2")).toBe(false);
  const v1 = JSON.parse(data.get("hp.v1.scene") ?? "null").data;
  expect(v1.scene.v).toBe(1);
  expect(v1.scene.rain.intensity).toBe(0.3);
  expect(player.getState().keepSaved).toBe(false);
});

test("a rain preset writes the v1 scene exactly as before", () => {
  const scene = PRESETS["tin-roof-night"];
  expect(store.loadPreset("tin-roof-night")).toBe(true);
  const expected = { v: 1, data: { scene, preset: "tin-roof-night" } };
  expect(data.get("hp.v1.scene")).toBe(JSON.stringify(expected));
  expect(player.getState().scene).toBe(scene);
});

test("with fire on, layer edits persist under scene2", () => {
  store.applyCapabilities({
    fire: true,
    layers: ["rain", "fire"],
    sceneVersions: [1, 2],
  });
  expect(store.addLayer("fire")).toBe(true);
  expect(player.getState().layers.fire?.gain).toBe(0);
  expect(stored().scene.v).toBe(2);
  expect(data.has("hp.v1.scene")).toBe(false);
  expect(store.setParam("fuel.moisture", 0.7)).toBe(true);
  expect(store.setLayerGain("rain", -30)).toBe(true);
  expect(store.toggleMute("fire")).toBe(true);
  expect(store.toggleSolo("rain")).toBe(true);
  const [rain, fire] = stored().scene.layers;
  expect(rain).toMatchObject({ type: "rain", gain: -24, solo: true });
  expect(fire).toMatchObject({ type: "fire", mute: true });
  expect(fire.params.fuel.moisture).toBe(0.7);
  expect(store.removeLayer("fire")).toBe(true);
  expect(store.removeLayer("rain")).toBe(false);
  expect(store.loadPreset("mix/hearth-rain")).toBe(true);
  expect(stored()).toEqual({ scene: hearth, preset: "mix/hearth-rain" });
});

test("setAdvanced remembers the choice per layer in prefs", () => {
  store.setAdvanced("fire", true);
  expect(player.getState().prefs.advanced).toEqual({ fire: true });
  const saved = JSON.parse(data.get("hp.v1.prefs") ?? "null").data;
  expect(saved.advanced).toEqual({ fire: true });
});

test("loadMix applies the notice it is given", () => {
  store.loadMix(PRESETS["car-rain"], { notice: "Scene loaded: Car" });
  expect(player.getState().notice).toBe("Scene loaded: Car");
  expect(player.getState().layers).toEqual(RAIN_ONLY);
});

test("retryCapabilities refetches only after an unreachable config", async () => {
  const down = (async () =>
    new Response("no", { status: 500 })) as unknown as typeof fetch;
  player.setState({
    capabilities: {
      fire: false,
      layers: ["rain"],
      sceneVersions: [1],
      unreachable: true,
    } as never,
  });
  const ok = respond({
    fire: true,
    layers: ["rain", "fire"],
    sceneVersions: [1, 2],
  });
  await store.retryCapabilities(ok.fetchImpl);
  expect(ok.calls()).toBe(1);
  expect(player.getState().capabilities.unreachable).toBeFalsy();
  expect(store.fireAvailable(player.getState())).toBe(true);
  await store.retryCapabilities(down);
  expect(player.getState().capabilities.fire).toBe(true);
});
