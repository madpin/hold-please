// Stateless skill requests and live playback controls.
import { type AnyScene, canonicalSceneJSON, PRESETS } from "@hold-please/scene";
import { parseToken } from "./playback";
import type { Envelope } from "./verify";
import {
  fireKeys,
  fireNames,
  fireScenes,
  fireSlotId,
  names,
} from "./vocabulary";

const english = {
  welcome: "Welcome to Hold Please. Here’s drizzle on leaves.",
  help: "Try saying play thunderstorm, tin roof, or forest.",
  question: "What would you like to hear?",
  bye: "Goodbye.",
  unsupported: "This control is unavailable for live rain.",
  unavailable: "Custom scenes are unavailable. Try a preset.",
  slow: "That took too long. Try a preset.",
};
const fireHelp = {
  en: "Try saying play thunderstorm, tin roof, forest, or a fireplace.",
  pt: "Experimente dizer toque trovoada, telhado, floresta ou lareira.",
};
const portuguese: typeof english = {
  welcome: "Boas-vindas ao Hold Please. Ouça a garoa nas folhas.",
  help: "Experimente dizer toque trovoada, telhado ou floresta.",
  question: "O que você quer ouvir?",
  bye: "Até logo.",
  unsupported: "Esse controle não está disponível para chuva ao vivo.",
  unavailable:
    "Cenas personalizadas estão indisponíveis. Experimente uma predefinição.",
  slow: "Demorou demais. Experimente uma predefinição.",
};
type Deps = {
  origin: URL;
  sign: (id: string, seed: string) => string;
  save: (scene: AnyScene) => string | null;
  load: (id: string) => string | null;
  generate?: (query: string, signal: AbortSignal) => Promise<AnyScene>;
  timeoutMs?: number;
  // Offers the fire and mix presets; their streams are served from v2 scenes.
  fire?: boolean;
};
const plain = (text: string) => ({ type: "PlainText", text });
const response = (body: Record<string, unknown> = {}) => ({
  version: "1.0",
  response: body,
});
const keys = Object.keys(PRESETS) as (keyof typeof names)[];
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const RETRIES = 1;
const transient = new Set([
  "MEDIA_ERROR_INTERNAL_DEVICE_ERROR",
  "MEDIA_ERROR_UNKNOWN",
  "MEDIA_ERROR_INTERNAL_SERVER_ERROR",
]);
export async function handleAlexa({ request, context }: Envelope, deps: Deps) {
  const { type, intent } = request;
  const portugueseLocale = request.locale === "pt-BR";
  const base = portugueseLocale ? portuguese : english;
  const words = deps.fire
    ? { ...base, help: fireHelp[portugueseLocale ? "pt" : "en"] }
    : base;
  const prompt = (text: string) =>
    response({
      outputSpeech: plain(text),
      reprompt: { outputSpeech: plain(words.help) },
      shouldEndSession: false,
    });
  const event =
    type.startsWith("AudioPlayer.") || type.startsWith("PlaybackController.");
  const current = type.startsWith("AudioPlayer.")
    ? request.token
    : context?.AudioPlayer?.token;
  const token = parseToken(current);
  function play(
    id: string | null,
    seed: number,
    n = 0,
    retry = 0,
    previous?: string,
    speech?: string,
  ) {
    if (
      !id ||
      deps.origin.protocol !== "https:" ||
      deps.origin.port ||
      n > 0xffffffff
    )
      return event ? response() : prompt(words.help);
    const stream = {
      url: `${deps.origin.origin}/stream/${id}.mp3?seed=${seed}&sig=${deps.sign(id, String(seed))}`,
      token: ["hp1", id, seed, n, retry].join("."),
      offsetInMilliseconds: 0,
      ...(previous ? { expectedPreviousToken: previous } : {}),
    };
    return response({
      directives: [
        {
          type: "AudioPlayer.Play",
          playBehavior: previous ? "ENQUEUE" : "REPLACE_ALL",
          audioItem: { stream },
        },
      ],
      ...(!event ? { shouldEndSession: true } : {}),
      ...(speech ? { outputSpeech: plain(speech) } : {}),
    });
  }
  function start(scene: AnyScene, speech?: string) {
    return play(deps.save(scene), scene.seed, 0, 0, undefined, speech);
  }
  function resume(retry = 0, previous?: string) {
    return token && deps.load(token.id)
      ? play(token.id, token.seed, token.n + 1, retry, previous)
      : event
        ? response()
        : prompt(words.question);
  }
  const stop = { type: "AudioPlayer.Stop" };
  function navigate(step: 1 | -1) {
    const json = token && deps.load(token.id);
    const index = keys.findIndex(
      (k) => canonicalSceneJSON(PRESETS[k]) === json,
    );
    const next = step === 1 ? index + 1 : Math.max(index, 0) - 1;
    return start(PRESETS[keys[(next + keys.length) % keys.length]]);
  }
  if (type === "PlaybackController.NextCommandIssued") return navigate(1);
  if (type === "PlaybackController.PreviousCommandIssued") return navigate(-1);
  if (type === "LaunchRequest")
    return start(PRESETS["drizzle-leaves"], words.welcome);
  if (type === "PlaybackController.PlayCommandIssued") return resume();
  if (type === "PlaybackController.PauseCommandIssued")
    return response({ directives: [stop] });
  if (type === "AudioPlayer.PlaybackNearlyFinished") return resume(0, current);
  if (
    type === "AudioPlayer.PlaybackFailed" &&
    token &&
    token.retry < RETRIES &&
    transient.has(request.error?.type ?? "")
  )
    // A failed queued item must not replace the stream that is still playing.
    return resume(
      token.retry + 1,
      request.currentPlaybackState?.token &&
        request.currentPlaybackState.token !== request.token
        ? request.currentPlaybackState.token
        : undefined,
    );
  if (type !== "IntentRequest") return response();
  switch (intent?.name) {
    case "PlaySceneIntent": {
      const slot = intent.slots?.preset;
      const match = slot?.resolutions?.resolutionsPerAuthority.find(
        (r) =>
          r.status.code === "ER_SUCCESS_MATCH" &&
          Object.hasOwn(PRESETS, r.values?.[0]?.value.id ?? ""),
      )?.values?.[0]?.value.id;
      const value = normalize(slot?.value ?? "");
      const key =
        keys.find((k) => k === match) ??
        keys.find((k) =>
          [k, ...names[k], PRESETS[k].name].some((s) => normalize(s) === value),
        );
      if (key) return start(PRESETS[key]);
      if (!deps.fire) return prompt(words.help);
      const resolved = slot?.resolutions?.resolutionsPerAuthority.find(
        (r) =>
          r.status.code === "ER_SUCCESS_MATCH" &&
          fireKeys.some((k) => fireSlotId(k) === r.values?.[0]?.value.id),
      )?.values?.[0]?.value.id;
      const fire =
        fireKeys.find((k) => fireSlotId(k) === resolved) ??
        fireKeys.find((k) =>
          [fireSlotId(k), ...fireNames[k].en, ...fireNames[k].pt].some(
            (s) => normalize(s) === value,
          ),
        );
      return fire ? start(fireScenes[fire]) : prompt(words.help);
    }
    case "DescribeSceneIntent": {
      if (!deps.generate) return prompt(words.unavailable);
      const query = intent.slots?.query?.value?.trim();
      if (!query || query.length > 500) return prompt(words.help);
      const signal = AbortSignal.timeout(deps.timeoutMs ?? 6500);
      try {
        const scene = await Promise.race([
          deps.generate(query, signal),
          new Promise<never>((_, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            }),
          ),
        ]);
        // A mix is only playable once the fireplace is on.
        if (scene.v !== 1 && !deps.fire) return prompt(words.slow);
        return start(scene);
      } catch {
        return prompt(words.slow);
      }
    }
    case "AMAZON.PauseIntent":
    case "AMAZON.NavigateHomeIntent":
      return response({ directives: [stop], shouldEndSession: true });
    case "AMAZON.CancelIntent":
    case "AMAZON.StopIntent":
      return response({
        directives: [
          stop,
          { type: "AudioPlayer.ClearQueue", clearBehavior: "CLEAR_ENQUEUED" },
        ],
        outputSpeech: plain(words.bye),
        shouldEndSession: true,
      });
    case "AMAZON.ResumeIntent":
    case "AMAZON.StartOverIntent":
    case "AMAZON.RepeatIntent":
      return resume();
    case "AMAZON.NextIntent":
      return navigate(1);
    case "AMAZON.PreviousIntent":
      return navigate(-1);
    case "AMAZON.LoopOnIntent":
    case "AMAZON.LoopOffIntent":
    case "AMAZON.ShuffleOnIntent":
    case "AMAZON.ShuffleOffIntent":
      return response({
        outputSpeech: plain(words.unsupported),
        shouldEndSession: true,
      });
    case "AMAZON.HelpIntent":
    case "AMAZON.FallbackIntent":
      return prompt(words.help);
    default:
      return response();
  }
}
