// Dev and flag-gated /visuals/fire route with a fixed-clock capture hook.
import { FIRE_PRESETS, type FirePresetId } from "@hold-please/scene";
import { useCallback, useEffect, useRef } from "react";
import type { FireScene } from "../visuals/fire";
import type { Tier } from "../visuals/quality";
import { Stage } from "../visuals/Stage";

declare global {
  interface Window {
    __fireShot?: (t: number) => FireScene["stats"];
  }
}
export async function fireDemoEnabled() {
  if (import.meta.env.DEV) return true;
  try {
    const response = await fetch("/api/config");
    return response.ok && (await response.json()).fire === true;
  } catch {
    return false;
  }
}
export function FireDemo() {
  const query = new URLSearchParams(location.search);
  const id = query.get("preset") ?? "fire/wood-hearth";
  const preset = FIRE_PRESETS[id as FirePresetId];
  if (!preset) throw Error(`Unknown fire preset: ${id}`);
  const fixed = query.has("t") || query.has("freeze");
  const time = useRef(Number(query.get("t") ?? 0));
  const clock = useCallback(
    () => (fixed ? time.current : performance.now() / 1000),
    [fixed],
  );
  const scene = useRef<FireScene>(null);
  useEffect(() => {
    window.__fireShot = (t) => {
      time.current = t;
      const api = scene.current;
      if (!api) throw Error("Fire stage unavailable");
      api.resize();
      return api.stats;
    };
    return () => {
      delete window.__fireShot;
    };
  }, []);
  return (
    <main
      style={{
        position: "fixed",
        inset: 0,
        width: query.has("w") ? Number(query.get("w")) : undefined,
        height: query.has("h") ? Number(query.get("h")) : undefined,
      }}
    >
      <Stage
        fireRef={scene}
        fire={{
          params: preset.layers[0].params,
          seed: Number(query.get("seed") ?? preset.seed),
          clock,
          quality: query.has("tier")
            ? (Number(query.get("tier")) as Tier)
            : "auto",
        }}
      />
    </main>
  );
}
