// Same-origin JSON client for the Hold Please API.
import {
  type AnyScene,
  clampScene,
  MixSchema,
  SceneSchema,
  upgradeAnyScene,
} from "@hold-please/scene";
import { z } from "zod";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const errorBody = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
const savedScene = z.object({
  id: z.string(),
  url: z.string().regex(/^\/s\/[\w-]+$/),
  shareUrl: z.url(),
  created: z.boolean(),
});
const fetchedScene = z.object({ id: z.string(), scene: SceneSchema });
export type SavedScene = z.infer<typeof savedScene>;

function retryAfter(header: string | null) {
  if (!header) return undefined;
  if (/^\d+$/.test(header)) return Number(header);
  const date = Date.parse(header);
  if (Number.isFinite(date))
    return Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

async function request(
  path: string,
  {
    method = "GET",
    body,
    signal,
  }: {
    method?: "GET" | "POST" | "DELETE";
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      mode: "same-origin",
      headers:
        method === "GET"
          ? undefined
          : {
              "X-HP": "1",
              "Content-Type": "application/json",
            },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (globalThis.navigator?.onLine === false)
      throw new ApiError(
        "offline",
        "You’re offline. Reconnect and try again.",
        0,
      );
    throw new ApiError(
      "network",
      "The server is unreachable. Try again shortly.",
      0,
    );
  }
  if (response.status === 204) return undefined;
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const parsed = errorBody.safeParse(data);
    throw new ApiError(
      parsed.data?.error.code ?? "http_error",
      parsed.data?.error.message ?? "The server couldn’t complete the request.",
      response.status,
      response.status === 429
        ? retryAfter(response.headers.get("Retry-After"))
        : undefined,
    );
  }
  return data;
}

export async function saveScene(scene: AnyScene) {
  const parsed = savedScene.safeParse(
    await request("/api/scenes", { method: "POST", body: { scene } }),
  );
  if (!parsed.success)
    throw new ApiError(
      "invalid_response",
      "The server didn’t return a usable share link.",
      200,
    );
  return parsed.data;
}

const fetchedMix = z.object({
  id: z.string(),
  scene: z.looseObject({ v: z.literal(2) }),
});

export async function getScene(
  id: string,
  signal?: AbortSignal,
): Promise<{ id: string; scene: AnyScene }> {
  const body = await request(`/api/scenes/${encodeURIComponent(id)}`, {
    signal,
  });
  const parsed = fetchedScene.safeParse(body);
  const mix = parsed.success ? null : fetchedMix.safeParse(body);
  if (mix?.success && mix.data.id === id) {
    try {
      return { id, scene: upgradeAnyScene(mix.data.scene) };
    } catch {}
  }
  if (!parsed.success || parsed.data.id !== id)
    throw new ApiError(
      "invalid_response",
      "This link didn’t return a playable scene.",
      200,
    );
  return { id, scene: clampScene(parsed.data.scene) };
}

const llmStatus = z.object({
  connected: z.boolean(),
  provider: z.enum(["openrouter", "custom"]).nullable(),
  source: z.enum(["user", "server", "none"]),
  model: z.string().optional(),
  host: z.string().optional(),
});
export type LlmStatus = z.infer<typeof llmStatus>;
export async function getLlmStatus() {
  const result = llmStatus.safeParse(await request("/api/llm/status"));
  if (!result.success)
    throw new ApiError(
      "invalid_response",
      "Couldn’t read the connection status.",
      200,
    );
  return result.data;
}
async function connect(path: string, body: unknown) {
  const result = await request(path, { method: "POST", body });
  if (!z.object({ connected: z.literal(true) }).safeParse(result).success)
    throw new ApiError(
      "invalid_response",
      "The server didn’t confirm the connection.",
      200,
    );
}
export function exchangeOpenRouter(code: string, verifier: string) {
  return connect("/api/llm/openrouter/exchange", { code, verifier });
}
export function connectEndpoint(input: {
  baseUrl: string;
  key: string;
  model: string;
}) {
  return connect("/api/llm/connect", input);
}
export async function disconnectLlm() {
  await request("/api/llm/connect", { method: "DELETE" });
}

const generatedScene = z.object({
  scene: z.union([SceneSchema, MixSchema]),
  notes: z.array(z.string()).optional(),
  source: z.enum(["user", "server"]),
  model: z.string(),
  clamped: z.array(z.string()),
  usage: z.record(z.string(), z.number()).optional(),
});
export type GeneratedScene = z.infer<typeof generatedScene>;

export async function nl(
  prompt: string,
  scene?: AnyScene,
  signal?: AbortSignal,
) {
  const result = generatedScene.safeParse(
    await request("/api/nl", {
      method: "POST",
      body: scene?.v === 2 ? { prompt, base: scene } : { prompt, scene },
      signal,
    }),
  );
  if (!result.success)
    throw new ApiError("invalid_response", "Unusable scene response", 200);
  return result.data;
}
