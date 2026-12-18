// Dev and flag-gated /visuals/fire route with a fixed-clock capture hook.
import {
  FIRE_PRESETS,
  type FirePresetId,
  type FireTimelineChunk,
} from "@hold-please/scene";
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
  const params = structuredClone(preset.layers[0].params);
  for (const [param, key] of [
    ["burn", "intensity"],
    ["size", "size"],
  ] as const) {
    if (query.has(param)) {
      const raw = query.get(param) ?? "";
      const n = raw.trim() ? Number(raw) : Number.NaN;
      if (!Number.isFinite(n) || n < 0 || n > 1)
        throw Error(`Invalid fire ${param}`);
      params.fire[key] = n;
    }
  }
  if (query.has("distance")) {
    const distance = Number(query.get("distance"));
    if (!(distance >= 0.3 && distance <= 30))
      throw Error("Distance must be 0.3 to 30 metres");
    params.fire.distance = distance;
  }
  const stages: Record<string, readonly [number, number, number]> = {
    collapse: [0.68, 0.8, 0.55],
    kindle: [0.14, 0.12, 1],
    roar: [0.97, 0.94, 0.79],
    embers: [0, 0.81, 0.055],
  };
  const stage = query.get("stage");
  let curves: FireTimelineChunk["curves"] | undefined;
  if (stage) {
    const sample = stages[stage];
    if (!Array.isArray(sample)) throw Error("Unknown fire stage");
    const [burn, heat, mass] = sample;
    curves = { burn: [[0, burn]], heat: [[0, heat]], mass: [[0, mass]] };
  }
  const fuel = query.get("fuel");
  if (fuel) {
    if (!["gas", "coal", "wood", "electric"].includes(fuel))
      throw Error("Unknown fuel");
    for (const kind of ["gas", "coal", "electric"] as const)
      params.fuel[kind] = Number(fuel === kind);
  }
  const fixed = query.has("t") || query.has("freeze");
  const time = useRef(Number(query.get("t") ?? 0));
  const clock = useCallback(
    () => (fixed ? time.current : performance.now() / 1000),
    [fixed],
  );
  const scene = useRef<FireScene>(null);
  useEffect(() => {
    if (stage === "collapse")
      scene.current?.event(
        { kind: "collapse", frame: 0, x: 0, amp: 0.95 },
        fixed ? 2.8 : clock() + 1,
      );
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
  }, [stage, fixed, clock]);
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
          params,
          curves,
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
