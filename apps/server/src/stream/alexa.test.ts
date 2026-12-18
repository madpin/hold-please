// Signed stream admission through the public HTTP routes.
import { expect, test } from "bun:test";
import { type IncomingMessage, request } from "node:http";
import { PRESETS } from "@hold-please/scene";
import { streamSigner } from "../alexa/playback";
import { createApp } from "../app";
import { openDatabase } from "../database";

test("signed MP3 fetches share a bounded Alexa bucket and retain render admission", async () => {
  const secret = Buffer.alloc(32, 1).toString("base64"),
    signer = streamSigner(secret);
  const db = openDatabase(":memory:");
  const app = createApp({
    db,
    webRoot: ".",
    publicUrl: new URL("https://example.org"),
    trustProxyHops: 0,
    secret,
    llmModels: ["example"],
    maxRenders: 4,
    alexaEnabled: true,
    alexaSkillId: "amzn1.ask.skill.test",
    now: () => 1700000000000,
  });
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: app.fetch,
  });
  const controllers: AbortController[] = [];
  try {
    const saved = await app.request("/api/scenes", {
      method: "POST",
      headers: { "X-HP": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ scene: PRESETS["drizzle-leaves"] }),
    });
    expect(saved.status).toBe(201);
    const { id } = (await saved.json()) as { id: string };
    const path = (seed: number) =>
      "/stream/" +
      id +
      ".mp3?seed=" +
      seed +
      "&sig=" +
      signer.sign(id, String(seed));
    expect(signer.valid(id, "1", signer.sign(id, "1"))).toBe(true);
    expect(signer.valid(id, "2", signer.sign(id, "1"))).toBe(false);
    const ordinary = `${path(1)}x`;
    const headers = {
      Range: "bytes=0-",
      "Icy-MetaData": "1",
      "User-Agent": "Alexa",
    };
    const head = await new Promise<IncomingMessage>((resolve, reject) => {
      request(
        new URL(path(1), server.url),
        { method: "HEAD", headers, agent: false },
        resolve,
      )
        .on("error", reject)
        .end();
    });
    head.resume();
    expect(head.statusCode).toBe(200);
    expect(head.headers["content-type"]).toBe("audio/mpeg");
    expect(head.headers["content-length"]).toBeUndefined();
    expect(head.headers["icy-metaint"]).toBeUndefined();
    async function get(url: string, method = "GET") {
      const controller = new AbortController();
      controllers.push(controller);
      return app.request(url, { method, headers, signal: controller.signal });
    }
    for (let i = 0; i < 4; i++) expect((await get(ordinary)).status).toBe(200);
    expect((await get(ordinary)).status).toBe(429);
    for (let i = 0; i < 5; i++)
      expect((await get(ordinary, "HEAD")).status).toBe(200);
    expect((await get(ordinary, "HEAD")).status).toBe(429);
    for (let i = 0; i < 40; i++) {
      const r = await get(path(10));
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("audio/mpeg");
      expect(r.headers.has("content-length")).toBe(false);
      expect(r.headers.has("icy-metaint")).toBe(false);
    }
    expect((await get(path(10))).status).toBe(429);
    for (const c of controllers) c.abort();
    expect((await get(path(11))).status).toBe(200);
    expect((await get(path(12))).status).toBe(200);
    expect((await get(path(13))).status).toBe(503);
    for (let i = 45; i < 120; i++) {
      const r = await get(path(10), "HEAD");
      expect(r.status).toBe(200);
      expect(r.headers.has("content-length")).toBe(false);
      expect(r.headers.has("icy-metaint")).toBe(false);
    }
    expect((await get(path(10), "HEAD")).status).toBe(429);
  } finally {
    for (const c of controllers) c.abort();
    await server.stop(true);
    app.stopTimers();
    db.close();
  }
});
