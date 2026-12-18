import { expect, test } from "bun:test";
import { createDefaultScene } from "@hold-please/scene";
import { RAIN_ONLY } from "../../state/layers";
import { surprisePatch } from "../scenes";
import { undoSurprisePatch } from "./surpriseHistory";

const isolated = "../../state/store?surpriseHistory";
const { player, setParam }: typeof import("../../state/store") = await import(
  isolated
);
const caps = {
  fire: true,
  layers: ["rain", "fire"],
  sceneVersions: [1, 2],
} as const;

test("five draws undo to the exact previous states and a manual edit clears history", () => {
  const descriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { setItem() {}, removeItem() {} },
  });
  try {
    player.setState({
      scene: createDefaultScene(234),
      layers: RAIN_ONLY,
      capabilities: {
        ...caps,
        layers: [...caps.layers],
        sceneVersions: [...caps.sceneVersions],
      },
      stash: null,
    });
    const starting = player.getState();
    const draw = (seed: number) => {
      const patch = surprisePatch(player.getState(), seed);
      if (!patch) throw new Error("Expected generated fire");
      player.setState(patch);
    };
    const undo = () => {
      const patch = undoSurprisePatch(player.getState());
      if (!patch) throw new Error("Expected undo");
      player.setState(patch);
    };
    draw(1);
    expect(player.getState().layers.fire?.gain).toBe(0);
    expect(player.getState().layers.rain).toBe(starting.layers.rain);
    undo();
    expect(player.getState().scene).toBe(starting.scene);
    expect(player.getState().layers).toBe(starting.layers);
    const draws = [];
    for (let i = 1; i <= 6; i++) {
      draw(i);
      draws.push(player.getState());
    }
    expect(player.getState().surpriseHistory.length).toBe(5);
    for (const previous of draws.slice(0, -1).reverse()) {
      undo();
      expect(player.getState().scene).toBe(previous.scene);
      expect(player.getState().layers).toBe(previous.layers);
    }
    expect(undoSurprisePatch(player.getState())).toBeNull();
    draw(7);
    player.setState({ tab: "Fire" });
    expect(player.getState().surpriseHistory.length).toBe(1);
    setParam("fire.intensity", 0.3);
    expect(undoSurprisePatch(player.getState())).toBeNull();
  } finally {
    if (descriptor)
      Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
