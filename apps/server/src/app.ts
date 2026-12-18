// Hono API, request middleware, and static web routes.

import type { Database } from "bun:sqlite";
import { createHmac, hkdfSync } from "node:crypto";
import { join } from "node:path";
import {
  canonicalMixJSON,
  DIRECTOR_VERSION,
  hashMix,
  listPresets,
  PRESETS,
  upgradeAnyScene,
} from "@hold-please/scene";
import { type Context, Hono } from "hono";
import { serveStatic } from "hono/bun";
import { etag } from "hono/etag";
import { html } from "hono/html";
import { routePath } from "hono/route";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { version } from "../package.json";
import { streamSigner } from "./alexa/playback";
import { alexaRoute } from "./alexa/route";
import type { VerificationDeps } from "./alexa/verify";
import { resolveClient } from "./client-ip";
import { TimelineCache, timelineRequest } from "./director-timeline";
import { createSessionCookies, SessionTooLarge } from "./llm/cookie";
import {
  type ExchangeFetch,
  exchangeKey,
  exchangeRequest,
} from "./llm/exchange";
import {
  type EndpointDeps,
  validateEndpoint,
  validEndpointKey,
} from "./llm/safe-fetch";
import { describeAnyScene, describeScene, sharePage } from "./metadata";
import { createNlRoute } from "./nl/route";
import { createLimiter } from "./rate-limit";
import { configRoute } from "./routes/config";
import {
  createSceneStore,
  readStoredScene,
  SCENE_MAX_BYTES,
  startRetention,
} from "./scenes";
import { logError, securityHeaders } from "./security";
import { BroadcastRegistry } from "./stream/broadcast";
import { streamScene } from "./stream/route";

const ALEXA_REQUESTS_PER_MINUTE = 600,
  ALEXA_STREAMS_PER_MINUTE = 120;
const IMMUTABLE = "public, max-age=31536000, immutable";
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const LOG_METHODS = new Set([...MUTATING, "GET", "HEAD", "OPTIONS"]);
const PRESET_LIST = Object.entries(PRESETS).map(([id, scene]) => ({
  id,
  name: scene.name,
  blurb: describeScene(scene),
  scene,
}));

const connectRequest = z.strictObject({
  baseUrl: z.string(),
  key: z.string().refine(validEndpointKey),
  model: z
    .string()
    .min(1)
    .max(200)
    .refine((model) => model.trim().length > 0 && !/\p{Cc}/u.test(model)),
});

type Env = {
  Bindings: { socketAddress?: string };
  Variables: { body: unknown };
};
type Options = {
  fire?: boolean;
  alexaEnabled?: boolean;
  alexaSkillId?: string;
  alexaVerification?: VerificationDeps;
  maxRenders?: number;
  maxRenderUnits?: number;
  maxListeners?: number;
  streamOpus?: boolean;
  timelineCacheEntries?: number;
  timelineCacheBytes?: number;
  webRoot: string;
  db: Database;
  publicUrl: URL;
  trustProxyHops: number;
  secret: string;
  llmModels: string[];
  openrouterApiKey?: string;
  fetch?: ExchangeFetch;
  allowPrivateLlmHosts?: boolean;
  resolveEndpoint?: EndpointDeps["resolve"];
  nlTimeoutMs?: number;
  llmFallbackDaily?: number;
  endpointCa?: string;
  exchangeTimeoutMs?: number;
  now?: () => number;
};

function error(
  context: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
) {
  if (
    !/^\/(api|stream|alexa|healthz)(?:\/|$)/.test(context.req.path) &&
    context.req.header("Accept")?.toLowerCase().includes("text/html")
  ) {
    context.header("Cache-Control", "no-store");
    return context.html(
      html`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${status} · hold-please</title><style>body{background:#101a23;color:#dce7ed;font:1rem system-ui;max-width:34rem;margin:18vh auto;padding:1rem}a{color:#abd2e3}</style><main><p>hold-please</p><h1>${status}</h1><p>${message}</p><a href="/">Return home</a></main></html>`,
      status,
    );
  }
  return context.json({ error: { code, message } }, status);
}

const TOO_LARGE = Symbol("too large");

// Reads at most maxBytes whatever Content-Length says, so chunked bodies are capped too.
async function readJSON(request: Request, maxBytes: number) {
  if (Number(request.headers.get("Content-Length")) > maxBytes)
    return TOO_LARGE;
  if (!request.body) return undefined;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return TOO_LARGE;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function jsonBody(maxBytes: number) {
  return async (context: Context<Env>, next: () => Promise<void>) => {
    const body = await readJSON(context.req.raw, maxBytes);
    if (body === TOO_LARGE)
      return error(
        context,
        413,
        "body_too_large",
        `Request body exceeds ${maxBytes / 1024} KB`,
      );
    context.set("body", body);
    await next();
  };
}

// Rejects dotfiles, backslashes and NULs after repeated percent-decoding.
function unsafeStaticPath(pathname: string) {
  let path = pathname;
  for (let round = 0; ; round++) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return true;
    }
    if (decoded === path) break;
    if (round === 3) return true;
    path = decoded;
  }
  return (
    path.includes("\\") ||
    path.includes("\0") ||
    path.split("/").some((segment) => segment.startsWith("."))
  );
}

export function createApp({
  fire = false,
  alexaEnabled = false,
  alexaSkillId,
  alexaVerification,
  maxRenders = 2,
  maxRenderUnits,
  maxListeners = 50,
  streamOpus = true,
  timelineCacheEntries,
  timelineCacheBytes,
  webRoot,
  db,
  publicUrl,
  trustProxyHops,
  secret,
  llmModels,
  openrouterApiKey,
  fetch: fetcher = fetch,
  allowPrivateLlmHosts = false,
  resolveEndpoint,
  nlTimeoutMs,
  llmFallbackDaily = 40,
  endpointCa,
  exchangeTimeoutMs = 15000,
  now = Date.now,
}: Options) {
  const app = new Hono<Env>();
  const scenes = createSceneStore(db, now);
  const timelineCache = new TimelineCache(
    timelineCacheEntries,
    timelineCacheBytes,
  );
  const broadcasts = new BroadcastRegistry({
    maxRenders,
    maxRenderUnits,
    maxListeners,
    timelineCache,
  });
  const timelineLimit = createLimiter(120, 60_000, now);
  const streamLimit = createLimiter(10, 60_000, now);
  const retention = startRetention(scenes);
  const saveLimit = createLimiter(20, 3_600_000, now);
  const cookies = createSessionCookies(secret, publicUrl, now);
  const connectLimit = createLimiter(10, 3_600_000, now);
  const exchangeLimit = createLimiter(10, 3_600_000, now);
  const readLimit = createLimiter(120, 60_000, now);
  const client = (context: Context<Env>) =>
    resolveClient(
      {
        forwardedFor: context.req.header("X-Forwarded-For"),
        cfConnectingIP: context.req.header("CF-Connecting-IP"),
        socket: context.env?.socketAddress,
      },
      trustProxyHops,
    );
  // Rate-limit logs carry a keyed hash of the client key, never the address itself.
  const logKey = Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(secret, "base64"),
      "",
      "hold-please/rate-log/v1",
      32,
    ),
  );
  const clientTag = (key: string) =>
    createHmac("sha256", logKey).update(key).digest("hex").slice(0, 8);
  const shareUrl = (path: string) => publicUrl.href.replace(/\/+$/, "") + path;
  const headers = securityHeaders(publicUrl);

  app.use("*", async (context, next) => {
    const start = performance.now();
    await next();
    for (const [name, value] of Object.entries(headers))
      context.header(name, value);
    console.info(
      JSON.stringify({
        method: LOG_METHODS.has(context.req.method)
          ? context.req.method
          : "OTHER",
        path: routePath(context),
        status: context.res.status,
        duration: performance.now() - start,
      }),
    );
  });
  app.onError((cause, context) => {
    logError(cause);
    return error(context, 500, "internal_error", "Internal server error");
  });
  app.use("/api/llm/*", async (context, next) => {
    context.header("Cache-Control", "no-store");
    await next();
  });
  app.use("/api/nl", async (context, next) => {
    context.header("Cache-Control", "no-store");
    await next();
  });
  app.use("/api/*", async (context, next) => {
    if (MUTATING.has(context.req.method)) {
      const origin = context.req.header("Origin");
      const site = context.req.header("Sec-Fetch-Site");
      if (
        context.req.header("X-HP") !== "1" ||
        (origin !== undefined && origin !== publicUrl.origin) ||
        (site !== undefined && site !== "same-origin" && site !== "none")
      ) {
        return error(
          context,
          403,
          "forbidden",
          "Request failed the same-origin check",
        );
      }
    }
    await next();
  });

  app.get("/healthz", (context) => {
    context.header("Cache-Control", "no-store");
    try {
      db.query("SELECT id FROM scenes LIMIT 1").get();
      return context.json({
        ok: true,
        version,
        db: true,
        renders: broadcasts.renders,
        listeners: broadcasts.listeners,
        opusListeners: broadcasts.opusListeners,
        fire,
      });
    } catch {
      return context.json({ ok: false, db: false }, 503);
    }
  });

  app.get("/api/config", configRoute(fire));

  const FIRE_PRESET_LIST = fire
    ? listPresets().map((preset) => ({
        ...preset,
        blurb: describeAnyScene(preset.scene),
      }))
    : [];
  app.get("/api/presets", (context) => {
    context.header("Cache-Control", "public, max-age=3600");
    return context.json({ presets: fire ? FIRE_PRESET_LIST : PRESET_LIST });
  });

  function limit(
    limiter: ReturnType<typeof createLimiter>,
    name: string,
    sharedKey?: string,
  ) {
    return async (context: Context<Env>, next: () => Promise<void>) => {
      const { key, source } = client(context);
      const retry = limiter.take(sharedKey ?? key);
      if (retry > 0) {
        console.info(
          JSON.stringify({
            event: "rate_limited",
            limiter: name,
            client: clientTag(key),
            via: source,
          }),
        );
        context.header("Retry-After", String(retry));
        return error(context, 429, "rate_limited", "Too many requests");
      }
      await next();
    };
  }

  const signer = alexaEnabled ? streamSigner(secret) : undefined;
  const alexaStreamLimit = alexaEnabled
    ? createLimiter(ALEXA_STREAMS_PER_MINUTE, 60000, now)
    : undefined;
  app.get("/stream/:id", async (context) => {
    const id = context.req.param("id");
    const signed =
      id.endsWith(".mp3") &&
      signer?.valid(
        id.slice(0, -4),
        context.req.query("seed"),
        context.req.query("sig"),
      );
    const admission =
      signed && alexaStreamLimit
        ? limit(alexaStreamLimit, "alexa_stream", "alexa")
        : limit(streamLimit, "stream");
    return admission(context, async () => {
      context.res = await streamScene(
        context,
        scenes,
        broadcasts,
        signed ? "alexa" : client(context).key,
        streamOpus,
        !!signed,
        fire,
      );
    });
  });
  app.post(
    "/api/director/timeline",
    limit(timelineLimit, "timeline"),
    jsonBody(1024),
    (context) => {
      const input = timelineRequest.safeParse(context.get("body"));
      if (!input.success)
        return error(
          context,
          400,
          "invalid_request",
          "Invalid timeline request",
        );
      const { slice, dv, fromSec, durSec } = input.data;
      if (dv !== DIRECTOR_VERSION)
        return error(
          context,
          409,
          "director_version",
          "Unsupported director version",
        );
      const entry = timelineCache.get(slice, dv, fromSec, durSec);
      return context.body(entry.json, 200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ETag: entry.etag,
      });
    },
  );

  const nlLimit = createLimiter(20, 3600000, now);
  const nl = createNlRoute({
    fire,
    db,
    now,
    cookies,
    models: llmModels,
    origin: publicUrl.origin,
    fetcher,
    endpoint: {
      allowPrivateLlmHosts,
      resolve: resolveEndpoint,
      ca: endpointCa,
    },
    timeoutMs: nlTimeoutMs,
    daily: llmFallbackDaily,
    key: openrouterApiKey,
  });
  const alexaLimit = alexaEnabled
    ? createLimiter(ALEXA_REQUESTS_PER_MINUTE, 60000, now)
    : undefined;
  app.use("/alexa", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (alexaLimit && signer && alexaSkillId) {
    const handle = alexaRoute({
      skillId: alexaSkillId,
      fire,
      verification: { now, ...alexaVerification },
      scenes,
      origin: publicUrl,
      sign: signer.sign,
      generate: openrouterApiKey
        ? async (ip, query, signal) => {
            if (nlLimit.take(ip)) throw new Error("quota");
            return nl.fallback(query, ip, signal);
          }
        : undefined,
    });
    app.post("/alexa", limit(alexaLimit, "alexa"), (c) =>
      handle(c, client(c).key),
    );
  } else
    app.post("/alexa", (c) => error(c, 404, "not_found", "Route not found"));
  app.post("/api/nl", limit(nlLimit, "nl"), (context) =>
    nl.handle(context, client(context).key),
  );

  app.post(
    "/api/scenes",
    limit(saveLimit, "save"),
    jsonBody(16 * 1024),
    async (context) => {
      const body = context.get("body");
      const input =
        body && typeof body === "object"
          ? (body as { scene?: unknown }).scene
          : undefined;
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        return error(context, 400, "invalid_scene", "Expected a scene object");
      }
      let scene: ReturnType<typeof upgradeAnyScene>;
      try {
        scene = upgradeAnyScene(input);
      } catch {
        return error(
          context,
          400,
          "invalid_scene",
          "Invalid scene JSON or schema version",
        );
      }
      if (!fire && scene.layers.some((layer) => layer.type === "fire")) {
        return error(
          context,
          400,
          "feature_disabled",
          "The fireplace is not enabled on this server",
        );
      }
      // A rain-only mix lowers to the v1 canonical form, so v1 ids stay stable.
      const json = canonicalMixJSON(scene);
      const schemaVersion = (JSON.parse(json) as { v: number }).v;
      if (Buffer.byteLength(json) > SCENE_MAX_BYTES) {
        return error(
          context,
          413,
          "scene_too_large",
          "Canonical scene exceeds 8 KB",
        );
      }
      const saved = scenes.save(
        hashMix(scene),
        schemaVersion,
        json,
        scene.name,
      );
      if (!saved)
        return error(context, 503, "scene_capacity", "Scene storage is full");
      const url = `/s/${saved.id}`;
      return context.json(
        { ...saved, url, shareUrl: shareUrl(url) },
        saved.created ? 201 : 200,
      );
    },
  );

  app.get("/api/scenes/:id", limit(readLimit, "read"), etag(), (context) => {
    const id = context.req.param("id");
    const json = scenes.load(id);
    if (json === null)
      return error(context, 404, "not_found", "Scene not found");
    context.header("Cache-Control", IMMUTABLE);
    return context.json({ id, scene: readStoredScene(json) });
  });

  app.post(
    "/api/llm/openrouter/exchange",
    limit(exchangeLimit, "exchange"),
    jsonBody(1024),
    async (context) => {
      const input = exchangeRequest.safeParse(context.get("body"));
      if (!input.success)
        return error(
          context,
          400,
          "invalid_request",
          "Invalid exchange request",
        );
      try {
        const key = await exchangeKey(input.data, fetcher, exchangeTimeoutMs);
        if (key === null)
          return error(
            context,
            400,
            "exchange_failed",
            "OpenRouter rejected the exchange",
          );
        const value = cookies.sealSession({
          provider: "openrouter",
          model: llmModels[0],
          mode: "json_schema",
          key,
          iat: Math.floor(now() / 1000),
        });
        context.header("Set-Cookie", cookies.setCookie(value));
        return context.json({ connected: true });
      } catch {
        return error(
          context,
          502,
          "upstream_error",
          "OpenRouter exchange unavailable",
        );
      }
    },
  );
  app.post(
    "/api/llm/connect",
    limit(connectLimit, "connect"),
    jsonBody(4096),
    async (context) => {
      const input = connectRequest.safeParse(context.get("body"));
      if (!input.success)
        return error(
          context,
          400,
          "invalid_request",
          "Invalid connection request",
        );
      let url: URL;
      try {
        ({ url } = await validateEndpoint(input.data.baseUrl, {
          allowPrivateLlmHosts,
          resolve: resolveEndpoint,
        }));
      } catch {
        return error(
          context,
          400,
          "blocked_url",
          "Endpoint URL is unavailable or blocked",
        );
      }
      try {
        const value = cookies.sealSession({
          ...input.data,
          baseUrl: url.href.replace(/\/+$/, ""),
          provider: "custom",
          mode: "json_schema",
          iat: Math.floor(now() / 1000),
        });
        context.header("Set-Cookie", cookies.setCookie(value));
        return context.json({ connected: true });
      } catch (e) {
        if (e instanceof SessionTooLarge)
          return error(
            context,
            400,
            "invalid_request",
            "Invalid connection request",
          );
        throw e;
      }
    },
  );
  app.get("/api/llm/status", (context) => {
    const session = cookies.openSession(context.req.header("Cookie"));
    if (session)
      return context.json({
        connected: true,
        source: "user",
        provider: session.provider,
        ...(session.provider === "custom" && session.baseUrl
          ? { host: new URL(session.baseUrl).hostname }
          : {}),
        model: session.model,
      });
    if (openrouterApiKey)
      return context.json({
        connected: false,
        source: "server",
        provider: "openrouter",
        model: llmModels[0],
      });
    return context.json({ connected: false, source: "none", provider: null });
  });
  app.delete("/api/llm/connect", (context) => {
    context.header("Set-Cookie", cookies.clearCookie());
    return context.body(null, 204);
  });

  app.notFound((c) => error(c, 404, "not_found", "Page not found"));
  for (const [path, allow] of [
    ["/stream/:id", "GET, HEAD"],
    ["/healthz", "GET, HEAD"],
    ["/alexa", "POST"],
  ] as const) {
    app.all(path, (c) => {
      c.header("Allow", allow);
      return error(c, 405, "method_not_allowed", "Method not allowed");
    });
  }
  for (const path of ["/stream/*", "/alexa/*", "/healthz/*"])
    app.all(path, (c) => c.notFound());
  app.all("/api/*", (context) =>
    error(context, 404, "not_found", "API route not found"),
  );

  app.use("/s/:id", limit(readLimit, "read"));
  app.get("/s/:id", async (context) => {
    const id = context.req.param("id");
    const json = scenes.load(id);
    const file = Bun.file(join(webRoot, "index.html"));
    if (!(await file.exists()))
      return error(context, 503, "unavailable", "Page temporarily unavailable");
    if (json === null) {
      context.header("Cache-Control", "no-cache");
      return context.body(file, 404, {
        "Content-Type": "text/html; charset=utf-8",
      });
    }
    context.header("Cache-Control", "public, max-age=300");
    context.header("Content-Type", "text/html; charset=utf-8");
    return context.newResponse(
      sharePage(
        new Response(file, {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
        readStoredScene(json),
        shareUrl(`/s/${id}`),
      ).body,
    );
  });

  app.get("*", async (context, next) => {
    if (unsafeStaticPath(new URL(context.req.url).pathname))
      return context.notFound();
    await next();
  });
  app.get(
    "*",
    serveStatic({
      root: webRoot,
      onFound: (path, context) => {
        const hashedAsset =
          context.req.path.startsWith("/assets/") &&
          /-[\w-]{8}\.[a-z0-9]+$/i.test(path);
        context.header("Cache-Control", hashedAsset ? IMMUTABLE : "no-cache");
      },
    }),
  );
  app.get("/assets/*", (context) => context.notFound());
  app.get(
    "*",
    serveStatic({
      root: webRoot,
      path: "index.html",
      onFound: (_path, context) => context.header("Cache-Control", "no-cache"),
    }),
  );

  app.get("*", (c) =>
    error(c, 503, "unavailable", "Page temporarily unavailable"),
  );

  return Object.assign(app, {
    stopTimers() {
      broadcasts.stop();
      alexaLimit?.stop();
      alexaStreamLimit?.stop();
      streamLimit.stop();
      timelineLimit.stop();
      clearInterval(retention);
      nl.stop();
      nlLimit.stop();
      connectLimit.stop();
      exchangeLimit.stop();
      saveLimit.stop();
      readLimit.stop();
    },
  });
}
