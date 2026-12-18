// Parameter metadata and reactive values for fire controls.
import {
  FIRE_PARAMS,
  PARAMS,
  type Parameter,
  woodFraction,
} from "@hold-please/scene";
import { params as applyAudioParams } from "../../audio/EngineHost";
import { player, setParam } from "../../state/store";

const wood = { ...FIRE_PARAMS.fuel.gas, label: "Wood (rest)", default: 1 };
const parameters = new Map<string, Parameter>([["fuel.wood", wood]]);
for (const [group, entries] of Object.entries({ ...PARAMS, ...FIRE_PARAMS })) {
  for (const [key, param] of Object.entries(entries)) {
    if (typeof param === "object" && param !== null && "kind" in param)
      parameters.set(`${group}.${key}`, param as Parameter);
  }
}

export function paramMetadata(path: string) {
  const param = parameters.get(path);
  if (!param) throw new Error(`Unknown parameter ${path}`);
  return param;
}

export function useFireParam(path: string) {
  const [group, key] = path.split(".");
  const param = paramMetadata(path);
  const value = player((s) => {
    const fire = s.layers.fire?.params;
    if (path === "fuel.wood") return fire ? woodFraction(fire.fuel) : 0;
    const source = Object.hasOwn(FIRE_PARAMS, group) ? fire : s.scene;
    const values = source && Reflect.get(source, group);
    return (values ? Reflect.get(values, key) : param.default) as
      | number
      | string
      | boolean;
  });
  return [
    value,
    (next: number | string | boolean) => {
      if (setParam(path, next) && !Object.hasOwn(FIRE_PARAMS, group))
        applyAudioParams({
          [group]: Reflect.get(player.getState().scene, group),
        });
    },
  ] as const;
}
