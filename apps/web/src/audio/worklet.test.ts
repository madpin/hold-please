// Worklet entry test: the registered processor renders and routes port messages like the core.
/// <reference types="bun" />
import { expect, test } from "bun:test";
import { PRESETS } from "@hold-please/scene";
import { engineLayers } from "./mixLayers";
import { Processor, type ProcessorOptions } from "./processor";

type Port = {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: unknown): void;
};
type WorkletProcessor = {
  port: Port;
  process(inputs: unknown, outputs: Float32Array[][]): boolean;
};
type WorkletCtor = new (options: {
  processorOptions: ProcessorOptions;
}) => WorkletProcessor;

const scope = globalThis as unknown as Record<string, unknown>;
const posted: unknown[] = [];
let registered: WorkletCtor | undefined;
Object.assign(scope, {
  sampleRate: 48000,
  currentFrame: 0,
  currentTime: 0,
  AudioWorkletProcessor: class {
    port: Port = {
      onmessage: null,
      postMessage: (message: unknown) => {
        posted.push(message);
      },
    };
  },
  registerProcessor: (_name: string, ctor: WorkletCtor) => {
    registered = ctor;
  },
});
await import("./worklet");

test("the worklet entry renders and handles messages like the processor core", () => {
  if (!registered) throw new Error("No processor registered");
  const scene = PRESETS["window-storm"];
  const options: ProcessorOptions = { scene, tier: 0 };
  const node = new registered({ processorOptions: structuredClone(options) });
  const core = new Processor(48000, structuredClone(options), () => {});
  const layer = { type: "layer", scene, layers: engineLayers(scene) } as const;
  node.port.onmessage?.({ data: structuredClone(layer) });
  core.handle(structuredClone(layer));
  for (let block = 0; block < 100; block++) {
    const frame = block * 128;
    scope.currentFrame = frame;
    scope.currentTime = frame / 48000;
    const out = [new Float32Array(128), new Float32Array(128)];
    expect(node.process([], [out])).toBe(true);
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    core.process(left, right, frame, frame / 48000);
    expect(out[0]).toEqual(left);
    expect(out[1]).toEqual(right);
  }
  expect(posted[0]).toEqual({ type: "ready", origin: 0, sceneOffset: 0 });
});
