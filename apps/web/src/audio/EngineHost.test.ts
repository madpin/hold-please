// EngineHost against a stubbed AudioContext and worklet node: layer subscriptions and seekFire messages.
/// <reference types="bun" />
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { fireDirector, fireSlice, MIX_PRESETS } from "@hold-please/scene";
import type { ProcessorMessage } from "./processor";

type Sent = ProcessorMessage | { type: string };
const sent: Sent[] = [];
let options: { processorOptions: Record<string, unknown> } | undefined;

class FakeParam {
  value = 0;
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  cancelScheduledValues() {}
  cancelAndHoldAtTime() {}
  setTargetAtTime() {}
}
class FakeNode {
  gain = new FakeParam();
  fftSize = 32;
  connect(next: unknown) {
    return next;
  }
  getFloatTimeDomainData() {}
}
class FakeContext {
  currentTime = 0;
  baseLatency = 0;
  outputLatency = 0;
  sampleRate = 48000;
  state = "running";
  audioWorklet = { addModule: async () => {} };
  destination = {};
  resume = async () => {};
  suspend = async () => {};
  createGain = () => new FakeNode();
  createAnalyser = () => new FakeNode();
}
class FakeWorkletNode extends FakeNode {
  port = {
    postMessage: (message: Sent) => sent.push(message),
    onmessage: null as unknown,
  };
  constructor(_ctx: unknown, _name: string, opts: typeof options) {
    super();
    options = opts;
  }
}

const saved: Record<string, unknown> = {};
const stubs = {
  window: globalThis,
  location: { search: "" },
  AudioContext: FakeContext,
  AudioWorkletNode: FakeWorkletNode,
  fetch: () => Promise.reject(new Error("offline")),
};
let host: typeof import("./EngineHost");
let store: typeof import("../state/store");

beforeAll(async () => {
  for (const [key, value] of Object.entries(stubs)) {
    saved[key] = (globalThis as Record<string, unknown>)[key];
    (globalThis as Record<string, unknown>)[key] = value;
  }
  mock.module("./worklet?worker&url", () => ({ default: "worklet.js" }));
  store = await import("../state/store");
  host = await import("./EngineHost");
});
afterAll(() => {
  store.player.setState({ playing: false });
  for (const [key, value] of Object.entries(saved))
    (globalThis as Record<string, unknown>)[key] = value;
});

const fireOn = {
  fire: true,
  layers: ["rain", "fire"],
  sceneVersions: [1, 2],
};
const types = (from = 0) => sent.slice(from).map((m) => m.type);
const nextTick = (ms = 80) => new Promise((r) => setTimeout(r, ms));

test("layer edits post the right worklet messages and a seek restarts both timelines at the position", async () => {
  const mix = MIX_PRESETS["mix/hearth-rain"];
  store.applyCapabilities(fireOn);
  store.loadMix(mix);
  expect(host.firePosition()).toBe(0);
  host.seekFire(600);
  expect(host.firePosition()).toBe(600);
  await host.play();
  await nextTick();
  expect(sent).toContainEqual(
    expect.objectContaining({ type: "restart", position: 600 }),
  );
  const construct = options?.processorOptions as {
    fireChunk?: { t0: number };
  };
  expect(construct.fireChunk?.t0).toBe(0);

  const before = sent.length;
  store.toggleMute("fire");
  expect(types(before)).toContain("layer");
  expect(types(before)).not.toContain("restart");

  const beforeSeek = sent.length;
  host.seekFire(3600);
  await nextTick();
  const restart = sent.slice(beforeSeek).find((m) => m.type === "restart") as
    | Extract<ProcessorMessage, { type: "restart" }>
    | undefined;
  expect(restart?.position).toBe(3600);
  const params = store.player.getState().layers.fire?.params;
  if (!params) throw new Error("Expected a fire layer");
  const expected = fireDirector(
    fireSlice(store.player.getState().scene.seed, params),
    3600,
    300,
  );
  expect(restart?.fireChunk?.t0).toBe(expected.t0);
  expect(restart?.fireChunk?.t1).toBe(expected.t1);
});

test("a seek puts the rain and fire timelines on the same scene second, with the rain chunk following the restart", async () => {
  for (const position of [3700, 0, 905]) {
    const from = sent.length;
    host.seekFire(position);
    await nextTick();
    const after = sent.slice(from);
    const restart = after.find((m) => m.type === "restart") as
      | Extract<ProcessorMessage, { type: "restart" }>
      | undefined;
    const rain = after.find((m) => m.type === "timeline") as
      | Extract<ProcessorMessage, { type: "timeline" }>
      | undefined;
    const start = Math.floor(position / 300) * 300;
    expect(restart?.position).toBe(position);
    expect(restart?.fireChunk?.t0).toBe(start);
    expect(rain?.chunk.t0).toBe(start);
    expect(rain?.chunk.t1).toBe(restart?.fireChunk?.t1 ?? Number.NaN);
    expect(rain?.chunk.seed).toBe(restart?.fireChunk?.seed ?? Number.NaN);
    expect(after.indexOf(rain as Sent)).toBeGreaterThan(
      after.indexOf(restart as Sent),
    );
  }
});
