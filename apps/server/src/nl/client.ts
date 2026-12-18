// Completion transports, capability negotiation and one validation repair.
import type { AnyScene } from "@hold-please/scene";
import type { ExchangeFetch } from "../llm/exchange";
import { callCustomEndpoint, type EndpointDeps } from "../llm/safe-fetch";
import { EndpointError } from "../llm/ssrf";
import { boundedText } from "./body";
import {
  fireGroups,
  groups,
  mixOutputSchema,
  rainGroups,
  sceneOutputSchema,
  sharedGroups,
} from "./llm-schema";
import {
  completionText,
  FIRE_DROPPED,
  hasFireLayer,
  InvalidSceneOutput,
  normalize,
  normalizeMix,
  parseObject,
  record,
} from "./parse";
import { messages } from "./prompt";

const MODES = ["json_schema", "json_object", "prompt"] as const;
export type Mode = (typeof MODES)[number];
export const MAX_TOKENS = 4096;
export const NL_TIMEOUT_MS = 45000;
export class NlError extends Error {
  constructor(
    readonly status: 400 | 401 | 402 | 413 | 422 | 429 | 502 | 504,
    readonly code: string,
    message: string,
    readonly retry?: number,
  ) {
    super(message);
  }
}
const upstreamError = () =>
  new NlError(502, "llm_upstream_error", "Scene provider unavailable");
type Connection = {
  provider: "custom" | "openrouter";
  model: string;
  key: string;
  baseUrl?: string;
  mode: Mode;
};
type Options = {
  connection: Connection;
  models: string[];
  origin: string;
  fetcher: ExchangeFetch;
  endpoint?: EndpointDeps;
  timeoutMs?: number;
  shared?: boolean;
  fire?: boolean;
  signal?: AbortSignal;
  beforeCall?: (mode: Mode) => void | Promise<void>;
};
function failure(status: number, retry: string | null, shared?: boolean) {
  if ((status === 401 || status === 403) && !shared)
    return new NlError(
      401,
      "llm_key_rejected",
      "Reconnect your scene provider",
    );
  if (status === 402)
    return new NlError(
      402,
      "llm_payment_required",
      "The scene provider requires credit",
    );
  if (status === 404)
    return new NlError(
      502,
      "llm_no_endpoint",
      "No endpoint available. Check OpenRouter privacy settings for free models.",
    );
  if (status === 429)
    return new NlError(
      429,
      "llm_rate_limited",
      "Scene provider rate limit reached",
      retry && /^\d+$/.test(retry) ? Math.min(3600, Number(retry)) : undefined,
    );
  return upstreamError();
}
async function call(options: Options, payload: Record<string, unknown>) {
  const { connection: c } = options;
  const signal =
    options.signal ?? AbortSignal.timeout(options.timeoutMs ?? NL_TIMEOUT_MS);
  try {
    const response =
      c.provider === "custom"
        ? await callCustomEndpoint(c, payload, options.endpoint)
        : await options.fetcher(
            "https://openrouter.ai/api/v1/chat/completions",
            {
              method: "POST",
              signal,
              redirect: "error",
              headers: {
                Authorization: `Bearer ${c.key}`,
                "Content-Type": "application/json",
                "HTTP-Referer": options.origin,
                "X-OpenRouter-Title": "hold-please",
              },
              body: JSON.stringify(payload),
            },
          );
    return {
      status: response.status,
      retry: response.headers.get("Retry-After"),
      text: await boundedText(response.body, 256 * 1024),
    };
  } catch (e) {
    if (
      (c.provider === "openrouter" && signal.aborted) ||
      (e instanceof EndpointError && e.code === "timeout")
    )
      throw new NlError(504, "llm_timeout", "Scene provider timed out");
    if (e instanceof EndpointError)
      throw new NlError(
        ["blocked_host", "invalid_url"].includes(e.code) ? 400 : 502,
        e.code,
        "Custom endpoint unavailable or blocked",
      );
    throw upstreamError();
  }
}
function tokenUsage(value: unknown) {
  if (!record(value)) return undefined;
  return Object.fromEntries(
    ["prompt_tokens", "completion_tokens", "total_tokens", "cost"].flatMap(
      (key) =>
        typeof value[key] === "number" && Number.isFinite(value[key])
          ? [[key, value[key]]]
          : [],
    ),
  );
}
export async function generate(
  prompt: string,
  base: AnyScene | undefined,
  options: Options,
) {
  const { connection: c, models } = options;
  const fire = options.fire === true;
  const outputSchema = fire ? mixOutputSchema : sceneOutputSchema;
  const conversation = messages(prompt, base, fire);
  let repaired = false;
  for (let i = MODES.indexOf(c.mode); i < MODES.length; ) {
    const mode = MODES[i];
    const payload = {
      messages: conversation,
      temperature: 0.7,
      max_tokens: MAX_TOKENS,
      ...(mode === "json_schema"
        ? {
            response_format: {
              type: mode,
              json_schema: {
                name: "scene",
                strict: true,
                schema: outputSchema,
              },
            },
          }
        : mode === "json_object"
          ? { response_format: { type: mode } }
          : {}),
      ...(c.provider === "openrouter"
        ? {
            models: models.includes(c.model)
              ? [c.model, ...models.filter((m) => m !== c.model)]
              : models,
            ...(!models.includes(c.model) ? { model: c.model } : {}),
            provider: { require_parameters: true },
            plugins: [{ id: "response-healing" }],
            reasoning: { effort: "low" },
            stream: false,
          }
        : {}),
    };
    options.signal?.throwIfAborted();
    await options.beforeCall?.(mode);
    const { status, retry, text } = await call(options, payload);
    if (status < 200 || status >= 300) {
      const unsupported =
        status === 400 ||
        (![401, 402, 403, 429].includes(status) &&
          /(?:unsupported|not support|no endpoints)[^\n]{0,160}(?:response.format|structured|parameters)|(?:response.format|structured output)[^\n]{0,80}(?:unsupported|not supported|unavailable)/i.test(
            text,
          ));
      if (unsupported && i < 2) {
        i++;
        continue;
      }
      throw failure(
        status === 404 || (/no endpoints/i.test(text) && unsupported)
          ? 404
          : status,
        retry,
        options.shared,
      );
    }
    let repairMessage = "Expected a complete JSON scene in message content";
    try {
      const data = JSON.parse(text);
      const raw = parseObject(
        completionText(data?.choices?.[0]?.message?.content),
      );
      const result = fire
        ? normalizeMix(raw, true, base)
        : {
            ...normalize(raw),
            ...(hasFireLayer(raw) ? { notes: [FIRE_DROPPED] } : {}),
          };
      const model =
        typeof data.model === "string" &&
        data.model.length <= 200 &&
        !/\p{Cc}/u.test(data.model)
          ? data.model
          : c.model;
      const usage = tokenUsage(data.usage);
      if (
        [raw.name, result.scene.name, model].some(
          (v) => typeof v === "string" && v.includes(c.key),
        )
      )
        throw upstreamError();
      const hasAll = (
        values: unknown,
        source: Record<string, Record<string, unknown>>,
      ) =>
        Object.entries(source).every(([group, params]) => {
          const fields = record(values) ? values[group] : undefined;
          return (
            record(fields) &&
            Object.keys(fields).length === Object.keys(params).length &&
            Object.keys(params).every((k) => Object.hasOwn(fields, k))
          );
        });
      const complete = fire
        ? Object.keys(raw).length === mixOutputSchema.required.length &&
          raw.name === result.scene.name &&
          hasAll(raw.shared, sharedGroups) &&
          (["rain", "fire"] as const).every((type) => {
            const layer = raw[type];
            return (
              layer === null ||
              (record(layer) &&
                hasAll(layer.params, type === "rain" ? rainGroups : fireGroups))
            );
          })
        : Object.keys(raw).length === sceneOutputSchema.required.length &&
          raw.name === result.scene.name &&
          hasAll(raw, groups);
      return { ...result, model, usage, mode, complete };
    } catch (e) {
      if (e instanceof NlError) throw e;
      if (e instanceof InvalidSceneOutput) repairMessage = e.message;
    }
    if (repaired)
      throw new NlError(
        422,
        "llm_invalid",
        "Scene provider returned an invalid scene",
      );
    repaired = true;
    conversation.push({
      role: "user",
      content: `Repair the scene: ${repairMessage}. Return only complete scene JSON.`,
    });
  }
  throw upstreamError();
}
