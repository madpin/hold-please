// Skill directive, model, and token contract tests.
import { expect, test } from "bun:test";
import { canonicalSceneJSON, PRESETS } from "@hold-please/scene";
import { handleAlexa } from "./handler";
import { parseToken } from "./playback";

import { envelope } from "./verify";
import { fireKeys, fireSlotId, names } from "./vocabulary";

const fixtures: Record<string, { type: string }> = await Bun.file(
  new URL("./requests.json", import.meta.url),
).json();
const id = "12345678",
  token = "hp1.12345678.1.0.0";
const deps = {
  save: () => id,
  load: () => canonicalSceneJSON(PRESETS["drizzle-leaves"]),
  origin: new URL("https://example.org/base"),
  sign: () => "mac",
};
async function run(
  key: keyof typeof fixtures,
  extra = {},
  overrides: Partial<Parameters<typeof handleAlexa>[1]> = {},
  contextToken = token,
) {
  const input = envelope.parse({
    request: {
      ...fixtures[key],
      timestamp: "2026-01-02T03:04:05Z",
      token,
      ...extra,
    },
    context: { AudioPlayer: { token: contextToken } },
  });
  return (await handleAlexa(input, { ...deps, ...overrides })).response;
}
const play = (seed: number, n = 0, retry = 0, previous?: string) => ({
  type: "AudioPlayer.Play",
  playBehavior: previous ? "ENQUEUE" : "REPLACE_ALL",
  audioItem: {
    stream: {
      url: `https://example.org/stream/${id}.mp3?seed=${seed}&sig=mac`,
      token: ["hp1", id, seed, n, retry].join("."),
      offsetInMilliseconds: 0,
      ...(previous ? { expectedPreviousToken: previous } : {}),
    },
  },
});
test("launch and slot resolution, spoken aliases and reprompts", async () => {
  const launch = await run("LaunchRequest", { locale: "pt-BR" });
  expect(launch.directives).toEqual([play(1)]);
  expect(launch.shouldEndSession).toBe(true);
  expect(launch.outputSpeech).toEqual({
    type: "PlainText",
    text: expect.stringContaining("garoa"),
  });
  for (const [key, seed] of [
    ["resolution", 4],
    ["synonym", 2],
  ] as const)
    expect(await run(key)).toEqual({
      directives: [play(seed)],
      shouldEndSession: true,
    });
  expect(await run("unknownPreset")).toEqual({
    outputSpeech: expect.anything(),
    reprompt: expect.anything(),
    shouldEndSession: false,
  });
});
test("voice transport and session controls", async () => {
  for (const key of [
    "AMAZON.ResumeIntent",
    "AMAZON.StartOverIntent",
    "AMAZON.RepeatIntent",
  ] as const)
    expect(await run(key)).toEqual({
      directives: [play(1, 1)],
      shouldEndSession: true,
    });
  for (const bad of ["", "garbage"])
    expect(
      (await run("AMAZON.ResumeIntent", {}, {}, bad)).shouldEndSession,
    ).toBe(false);
  for (const key of [
    "AMAZON.PauseIntent",
    "AMAZON.NavigateHomeIntent",
  ] as const)
    expect(await run(key)).toEqual({
      directives: [{ type: "AudioPlayer.Stop" }],
      shouldEndSession: true,
    });
  for (const key of ["AMAZON.StopIntent", "AMAZON.CancelIntent"] as const)
    expect(await run(key)).toEqual({
      outputSpeech: { type: "PlainText", text: "Goodbye." },
      directives: [
        { type: "AudioPlayer.Stop" },
        { type: "AudioPlayer.ClearQueue", clearBehavior: "CLEAR_ENQUEUED" },
      ],
      shouldEndSession: true,
    });
  expect((await run("AMAZON.NextIntent")).directives).toEqual([play(2)]);
  expect((await run("AMAZON.PreviousIntent")).directives).toEqual([play(9)]);
  for (const key of ["AMAZON.HelpIntent", "AMAZON.FallbackIntent"] as const)
    expect((await run(key)).reprompt).toBeDefined();
  for (const key of [
    "AMAZON.ShuffleOnIntent",
    "AMAZON.ShuffleOffIntent",
    "AMAZON.LoopOnIntent",
    "AMAZON.LoopOffIntent",
  ] as const)
    expect(await run(key)).toEqual({
      outputSpeech: {
        type: "PlainText",
        text: expect.stringContaining("live rain"),
      },
      shouldEndSession: true,
    });
});
test("controller and player responses carry only applicable directives", async () => {
  for (const key of [
    "AudioPlayer.PlaybackStarted",
    "AudioPlayer.PlaybackStopped",
    "AudioPlayer.PlaybackFinished",
    "SessionEndedRequest",
    "System.ExceptionEncountered",
    "Unknown",
  ] as const)
    expect(await run(key)).toEqual({});
  expect(await run("PlaybackController.PlayCommandIssued")).toEqual({
    directives: [play(1, 1)],
  });
  expect(await run("PlaybackController.PauseCommandIssued")).toEqual({
    directives: [{ type: "AudioPlayer.Stop" }],
  });
  expect(await run("AudioPlayer.PlaybackNearlyFinished")).toEqual({
    directives: [play(1, 1, 0, token)],
  });
  for (const [event, intent] of [
    ["PlaybackController.NextCommandIssued", "AMAZON.NextIntent"],
    ["PlaybackController.PreviousCommandIssued", "AMAZON.PreviousIntent"],
  ] as const) {
    const device = await run(event);
    expect(device.directives).toEqual((await run(intent)).directives);
    expect(device.outputSpeech).toBeUndefined();
    expect(device.shouldEndSession).toBeUndefined();
  }
  const error = { type: "MEDIA_ERROR_INTERNAL_DEVICE_ERROR" };
  expect(await run("AudioPlayer.PlaybackFailed", { error })).toEqual({
    directives: [play(1, 1, 1)],
  });
  const playing = "hp1.12345678.1.5.0";
  expect(
    await run("AudioPlayer.PlaybackFailed", {
      error,
      currentPlaybackState: { token: playing },
    }),
  ).toEqual({ directives: [play(1, 1, 1, playing)] });
  expect(
    await run("AudioPlayer.PlaybackFailed", {
      error,
      token: "hp1.12345678.1.1.1",
    }),
  ).toEqual({});
  expect(
    await run("AudioPlayer.PlaybackFailed", {
      error: { type: "MEDIA_ERROR_INVALID_REQUEST" },
    }),
  ).toEqual({});
});
test("description saves a generated scene or asks for a preset", async () => {
  expect(
    (
      await run(
        "DescribeSceneIntent",
        {},
        {
          generate: async (query) => {
            expect(query).toBe("gentle morning rain");
            return PRESETS["car-rain"];
          },
        },
      )
    ).directives,
  ).toEqual([play(6)]);
  for (const generate of [
    undefined,
    async () => {
      throw new Error();
    },
    async () => new Promise<never>(() => {}),
  ])
    expect(
      await run("DescribeSceneIntent", {}, { generate, timeoutMs: 5 }),
    ).toEqual({
      outputSpeech: expect.anything(),
      reprompt: expect.anything(),
      shouldEndSession: false,
    });
});
test("tokens reject malformed or unbounded counters", () => {
  expect(parseToken(token)).toEqual({ id, seed: 1, n: 0, retry: 0 });
  for (const bad of [
    "x",
    `${token}.`,
    token.replace(id, "../"),
    token.replace(".1.", ".4294967296."),
    token.replace(".0.0", ".0.3"),
  ])
    expect(parseToken(bad)).toBeNull();
});
test("all locale models agree with the handler and runtime vocabulary", async () => {
  const pkg = new URL("../../../../alexa/skill-package/", import.meta.url);
  const manifest = (await Bun.file(new URL("skill.json", pkg)).json()).manifest;
  const { endpoint, regions, interfaces } = manifest.apis.custom;
  expect(new URL(endpoint.uri).protocol).toBe("https:");
  expect(endpoint.sslCertificateType).toBe("Trusted");
  expect(Object.keys(regions).sort()).toEqual(["EU", "FE", "NA"]);
  expect(interfaces).toEqual([{ type: "AUDIO_PLAYER" }]);
  for (const locale of ["en-US", "en-GB", "pt-BR"]) {
    const { languageModel: m } = (
      await Bun.file(
        new URL(`interactionModels/custom/${locale}.json`, pkg),
      ).json()
    ).interactionModel;
    const expected = Object.keys(fixtures).filter((k) => k.endsWith("Intent"));
    expect(m.intents.map((i: { name: string }) => i.name).sort()).toEqual(
      expected.sort(),
    );
    const samples: string[] = m.intents.flatMap(
      (i: { samples?: string[] }) => i.samples ?? [],
    );
    expect(new Set(samples).size).toBe(samples.length);
    expect(
      samples
        .filter((s) => s.includes("{query}"))
        .every((s) => s.trim() !== "{query}"),
    ).toBe(true);
    const values = m.types[0].values;
    // Rain ids first, then the fire ids from the generated vocabulary (F11).
    const rainValues = values.slice(0, Object.keys(PRESETS).length);
    expect(rainValues.map((v: { id: string }) => v.id)).toEqual(
      Object.keys(PRESETS),
    );
    expect(
      values.slice(rainValues.length).map((v: { id: string }) => v.id),
    ).toEqual(fireKeys.map(fireSlotId));
    for (const v of rainValues)
      for (const spoken of [v.name.value, ...v.name.synonyms])
        expect(
          names[v.id as keyof typeof names] as readonly string[],
        ).toContain(spoken);
  }
});
