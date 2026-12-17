// HTTP negotiation and subscription for saved scene broadcasts.

import { upgradeScene } from "@hold-please/scene";
import type { Context } from "hono";
import type { createSceneStore } from "../scenes";
import { BroadcastLimit, type BroadcastRegistry } from "./broadcast";
import { validStartTime } from "./renderer";

function numberParam(raw: string | undefined) {
  if (raw === undefined) return undefined;
  return /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)
    ? Number(raw)
    : Number.NaN;
}

export async function streamScene(
  context: Context,
  scenes: ReturnType<typeof createSceneStore>,
  broadcasts: BroadcastRegistry,
  ip: string,
) {
  const format = context.req.query("f") ?? "mp3";
  if (format !== "mp3") {
    const opus = format === "opus";
    return context.json(
      {
        error: opus
          ? {
              code: "format_unavailable",
              message: "Opus streaming is unavailable",
            }
          : { code: "bad_format", message: "Unknown stream format" },
      },
      opus ? 406 : 400,
    );
  }
  const t = numberParam(context.req.query("t")) ?? 0;
  const seed = numberParam(context.req.query("seed"));
  const sleepMin = numberParam(context.req.query("sleepMin"));
  if (
    !validStartTime(t) ||
    (seed !== undefined && (!Number.isInteger(seed) || seed > 0xffff_ffff)) ||
    (sleepMin !== undefined && !(sleepMin >= 5 && sleepMin <= 480))
  ) {
    return context.json(
      {
        error: {
          code: "bad_request",
          message: "Invalid stream time, seed or sleep duration",
        },
      },
      400,
    );
  }
  const id = (context.req.param("id") ?? "").replace(/\.mp3$/, "");
  const json = scenes.load(id);
  if (json === null)
    return context.json(
      { error: { code: "not_found", message: "Scene not found" } },
      404,
    );
  const scene = upgradeScene(json);
  const headers = {
    "Content-Type": "audio/mpeg",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
    "icy-name": `hold-please ${scene.name.replace(/[^ -~]/gu, " ")}`
      .slice(0, 128)
      .trimEnd(),
  };
  // Hono dispatches HEAD to GET and discards the body.
  if (context.req.method === "HEAD") return context.body(null, 200, headers);
  try {
    const body = await broadcasts.subscribe({
      id,
      scene,
      seed: seed ?? scene.seed,
      t,
      ip,
      signal: context.req.raw.signal,
      sleepMin,
    });
    return context.body(body, 200, headers);
  } catch (e) {
    if (!(e instanceof BroadcastLimit)) throw e;
    context.header("Retry-After", String(e.retryAfter));
    return context.json(
      { error: { code: e.code, message: e.message } },
      e.status,
    );
  }
}
