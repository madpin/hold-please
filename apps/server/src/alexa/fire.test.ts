// Fire vocabulary: spoken phrases, slot ids, flag gating and committed interaction models.
import { expect, test } from "bun:test";
import {
  type AnyScene,
  FIRE_PRESETS,
  listPresets,
  MIX_PRESETS,
} from "@hold-please/scene";
import { handleAlexa } from "./handler";
import {
  LOCALES,
  type Locale,
  modelPath,
  withFireVocabulary,
} from "./interaction-model";
import { envelope } from "./verify";
import {
  fireKeys,
  fireNames,
  fireScenes,
  fireSlotId,
  names,
} from "./vocabulary";

type Options = { fire?: boolean; locale?: string; id?: string };

function request(value: string, locale: string, id?: string) {
  return envelope.parse({
    request: {
      type: "IntentRequest",
      timestamp: "2026-01-02T03:04:05Z",
      locale,
      intent: {
        name: "PlaySceneIntent",
        slots: {
          preset: {
            value,
            ...(id
              ? {
                  resolutions: {
                    resolutionsPerAuthority: [
                      {
                        status: { code: "ER_SUCCESS_MATCH" },
                        values: [{ value: { id } }],
                      },
                    ],
                  },
                }
              : {}),
          },
        },
      },
    },
  });
}
async function play(
  value: string,
  { fire = true, locale = "en-US", id }: Options = {},
) {
  const saved: AnyScene[] = [];
  const { response } = await handleAlexa(request(value, locale, id), {
    fire,
    save: (scene) => {
      saved.push(scene);
      return "12345678";
    },
    load: () => null,
    origin: new URL("https://example.org"),
    sign: () => "mac",
  });
  return { response, saved: saved[0] };
}

const phrases: [string, string][] = [
  ["a fireplace", "fire/wood-hearth"],
  ["fireplace", "fire/wood-hearth"],
  ["crackling log fire", "fire/wood-hearth"],
  ["wood stove with rain", "mix/cabin-storm"],
  ["wood stove", "fire/wood-stove"],
  ["cozy campfire", "fire/campfire"],
  ["gas fire", "fire/gas-log"],
  ["Gas Fire!", "fire/gas-log"],
  ["hearth and rain", "mix/hearth-rain"],
  ["campfire in the drizzle", "mix/campfire-drizzle"],
  ["sleepy embers", "mix/sleepy-embers"],
];
test("spoken phrases resolve to their presets", async () => {
  for (const [phrase, id] of phrases) {
    const { saved, response } = await play(phrase);
    expect(saved).toBe(fireScenes[id as keyof typeof fireScenes]);
    expect(response.directives).toHaveLength(1);
  }
});
test("every preset is reachable by slot id, name and preset name, in both languages", async () => {
  for (const key of fireKeys) {
    expect((await play("x", { id: fireSlotId(key) })).saved).toBe(
      fireScenes[key],
    );
    for (const language of ["en", "pt"] as const)
      for (const name of fireNames[key][language])
        expect((await play(name)).saved).toBe(fireScenes[key]);
  }
  const scenes = [
    ...Object.values(FIRE_PRESETS),
    ...Object.values(MIX_PRESETS),
  ];
  expect(new Set(fireKeys.map((k) => fireScenes[k]))).toEqual(new Set(scenes));
  expect(fireKeys).toHaveLength(22);
  expect(fireKeys).toEqual(
    listPresets()
      .filter((p) => p.kind !== "rain")
      .map((p) => p.id),
  );
});
test("slot ids replace the slash and spoken names never collide", () => {
  expect(fireSlotId("fire/wood-hearth")).toBe("fire-wood-hearth");
  expect(fireSlotId("mix/hearth-rain")).toBe("mix-hearth-rain");
  for (const language of ["en", "pt"] as const) {
    const spoken = [
      ...Object.values(names).flat(),
      ...fireKeys.flatMap((key) => fireNames[key][language]),
    ].map((name) => name.toLowerCase());
    expect(new Set(spoken).size).toBe(spoken.length);
  }
});
test("flag off: fire phrases and ids fall back to the help prompt", async () => {
  for (const [phrase, id] of phrases) {
    const { saved, response } = await play(phrase, {
      fire: false,
      id: fireSlotId(id as keyof typeof fireScenes),
    });
    expect(saved).toBeUndefined();
    expect(response.shouldEndSession).toBe(false);
    expect(JSON.stringify(response)).not.toMatch(/fireplace/);
  }
});
test("flag on mentions the fireplace in help", async () => {
  const { response } = await play("nothing");
  expect(JSON.stringify(response)).toContain("fireplace");
  const pt = await play("nada", { locale: "pt-BR" });
  expect(JSON.stringify(pt.response)).toContain("lareira");
});

test("committed interaction models match the generator", async () => {
  for (const locale of Object.keys(LOCALES) as Locale[]) {
    const committed = await Bun.file(modelPath(locale)).json();
    expect(withFireVocabulary(committed, locale)).toEqual(committed);
    const preset = committed.interactionModel.languageModel.types.find(
      (t: { name: string }) => t.name === "PRESET",
    );
    const ids = preset.values.map((v: { id: string }) => v.id);
    expect(ids).toHaveLength(Object.keys(names).length + fireKeys.length);
    for (const key of fireKeys) expect(ids).toContain(fireSlotId(key));
  }
});

function describe(query: string) {
  return envelope.parse({
    request: {
      type: "IntentRequest",
      timestamp: "2026-01-02T03:04:05Z",
      locale: "en-US",
      intent: {
        name: "DescribeSceneIntent",
        slots: { query: { value: query } },
      },
    },
  });
}
test("flag off: a generated mix is not started, flag on plays it", async () => {
  for (const fire of [false, true]) {
    const saved: AnyScene[] = [];
    const { response } = await handleAlexa(describe("a fire with rain"), {
      fire,
      save: (scene) => {
        saved.push(scene);
        return "12345678";
      },
      load: () => null,
      origin: new URL("https://example.org"),
      sign: () => "mac",
      generate: async () => MIX_PRESETS["mix/hearth-rain"],
    });
    const directives = (response as { directives?: unknown[] }).directives;
    expect(saved).toHaveLength(fire ? 1 : 0);
    expect(directives !== undefined).toBe(fire);
  }
});
