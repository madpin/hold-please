// Hono health and static web routes.

import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { version } from "../package.json";

export function createApp(webRoot: string) {
  const app = new Hono();

  app.get("/healthz", (context) => {
    context.header("Cache-Control", "no-store");
    return context.json({ ok: true, version });
  });

  app.get(
    "*",
    serveStatic({
      root: webRoot,
      onFound: (path, context) => {
        const hashedAsset =
          context.req.path.startsWith("/assets/") &&
          /-[\w-]{8}\.[a-z0-9]+$/i.test(path);
        context.header(
          "Cache-Control",
          hashedAsset ? "public, max-age=31536000, immutable" : "no-cache",
        );
      },
    }),
  );

  app.get("/assets/*", (context) => context.notFound());
  app.get(
    "*",
    serveStatic({
      root: webRoot,
      path: "index.html",
      onFound: (_path, context) => {
        context.header("Cache-Control", "no-cache");
      },
    }),
  );

  return app;
}
