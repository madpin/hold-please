// Tests for Hono health, static assets and SPA fallback.

import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../package.json";
import { createApp } from "./app";

test("serves the health endpoint, the SPA and static assets with appropriate caching", async () => {
  const webRoot = await mkdtemp(join(tmpdir(), "hold-please-static-"));
  const html = "<!doctype html><title>hold-please</title>";
  try {
    await mkdir(join(webRoot, "assets"));
    await Promise.all([
      writeFile(join(webRoot, "index.html"), html),
      writeFile(join(webRoot, "assets", "index-ABCdef09.js"), "export {};"),
      writeFile(join(webRoot, "assets", "plain.txt"), "plain"),
    ]);
    const app = createApp(webRoot);
    const health = await app.request("/healthz");
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, version });

    for (const path of ["/", "/index.html", "/example/route"]) {
      const response = await app.request(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(response.headers.get("cache-control")).toBe("no-cache");
      expect(await response.text()).toBe(html);
    }

    const asset = await app.request("/assets/index-ABCdef09.js");
    expect(asset.status).toBe(200);
    expect(asset.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(await asset.text()).toBe("export {};");

    const plain = await app.request("/assets/plain.txt");
    expect(plain.status).toBe(200);
    expect(plain.headers.get("cache-control")).toBe("no-cache");

    expect((await app.request("/assets/missing.js")).status).toBe(404);
  } finally {
    await rm(webRoot, { recursive: true, force: true });
  }
});
