// Hono API, request middleware, and static web routes.

import type { Database } from "bun:sqlite";
import { join } from "node:path";
import {
  canonicalSceneJSON,
  hashScene,
  PRESETS,
  upgradeScene,
} from "@hold-please/scene";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { serveStatic } from "hono/bun";
import { etag } from "hono/etag";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { version } from "../package.json";
import { describeScene, sharePage } from "./metadata";
import { clientIP, createLimiter } from "./rate-limit";
import { createSceneStore, SCENE_MAX_BYTES, startRetention } from "./scenes";

const IMMUTABLE = "public, max-age=31536000, immutable";
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PRESET_LIST = Object.entries(PRESETS).map(([id, scene]) => ({
  id,
  name: scene.name,
  blurb: describeScene(scene),
  scene,
}));

type Env = { Bindings: { socketAddress?: string } };
type Options = {
  webRoot: string;
  db: Database;
  publicUrl: URL;
  trustProxyHops: number;
  now?: () => number;
};

function error(
  context: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
) {
  return context.json({ error: { code, message } }, status);
}

export function createApp({
  webRoot,
  db,
  publicUrl,
  trustProxyHops,
  now = Date.now,
}: Options) {
  const app = new Hono<Env>();
  const scenes = createSceneStore(db, now);
  const retention = startRetention(scenes);
  const saveLimit = createLimiter(20, 3_600_000, now);
  const readLimit = createLimiter(120, 60_000, now);
  const ip = (context: Context<Env>) =>
    clientIP(
      context.req.header("X-Forwarded-For"),
      trustProxyHops,
      context.env?.socketAddress,
    );
  const shareUrl = (path: string) => publicUrl.href.replace(/\/+$/, "") + path;

  app.use("*", async (context, next) => {
    const start = performance.now();
    await next();
    context.header("Content-Security-Policy", CSP);
    context.header("X-Content-Type-Options", "nosniff");
    context.header("Referrer-Policy", "strict-origin-when-cross-origin");
    context.header("Permissions-Policy", "autoplay=(self)");
    console.info(
      JSON.stringify({
        method: context.req.method,
        path: context.req.path,
        status: context.res.status,
        duration: performance.now() - start,
      }),
    );
  });
  app.onError((_cause, context) =>
    error(context, 500, "internal_error", "Internal server error"),
  );
  app.use("/api/*", async (context, next) => {
    if (MUTATING.has(context.req.method)) {
      const origin = context.req.header("Origin");
      if (
        context.req.header("X-HP") !== "1" ||
        (origin !== undefined && origin !== publicUrl.origin)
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
      return context.json({ ok: true, version, db: true, renders: 0 });
    } catch {
      return context.json({ ok: false, db: false }, 503);
    }
  });

  app.get("/api/presets", (context) => {
    context.header("Cache-Control", "public, max-age=3600");
    return context.json({ presets: PRESET_LIST });
  });

  function limit(limiter: ReturnType<typeof createLimiter>) {
    return async (context: Context<Env>, next: () => Promise<void>) => {
      const retry = limiter.take(ip(context));
      if (retry > 0) {
        context.header("Retry-After", String(retry));
        return error(context, 429, "rate_limited", "Too many requests");
      }
      await next();
    };
  }

  app.post(
    "/api/scenes",
    limit(saveLimit),
    bodyLimit({
      maxSize: 16 * 1024,
      onError: (context) =>
        error(context, 413, "body_too_large", "Request body exceeds 16 KB"),
    }),
    async (context) => {
      let scene: ReturnType<typeof upgradeScene>;
      try {
        const body = await context.req.json();
        const input = body?.scene;
        if (!input || typeof input !== "object" || Array.isArray(input)) {
          return error(
            context,
            400,
            "invalid_scene",
            "Expected a scene object",
          );
        }
        scene = upgradeScene(input);
      } catch {
        return error(
          context,
          400,
          "invalid_scene",
          "Invalid scene JSON or schema version",
        );
      }
      const json = canonicalSceneJSON(scene);
      if (Buffer.byteLength(json) > SCENE_MAX_BYTES) {
        return error(
          context,
          413,
          "scene_too_large",
          "Canonical scene exceeds 8 KB",
        );
      }
      const saved = scenes.save(hashScene(scene), scene.v, json, scene.name);
      if (!saved)
        return error(context, 503, "scene_capacity", "Scene storage is full");
      const url = `/s/${saved.id}`;
      return context.json(
        { ...saved, url, shareUrl: shareUrl(url) },
        saved.created ? 201 : 200,
      );
    },
  );

  app.get("/api/scenes/:id", limit(readLimit), etag(), (context) => {
    const id = context.req.param("id");
    const json = scenes.load(id);
    if (json === null)
      return error(context, 404, "not_found", "Scene not found");
    context.header("Cache-Control", IMMUTABLE);
    return context.json({ id, scene: upgradeScene(json) });
  });

  app.all("/api/*", (context) =>
    error(context, 404, "not_found", "API route not found"),
  );

  app.use("/s/:id", limit(readLimit));
  app.get("/s/:id", async (context) => {
    const id = context.req.param("id");
    const json = scenes.load(id);
    const file = Bun.file(join(webRoot, "index.html"));
    if (!(await file.exists())) return context.notFound();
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
        upgradeScene(json),
        shareUrl(`/s/${id}`),
      ).body,
    );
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

  return Object.assign(app, {
    stopTimers() {
      clearInterval(retention);
      saveLimit.stop();
      readLimit.stop();
    },
  });
}
