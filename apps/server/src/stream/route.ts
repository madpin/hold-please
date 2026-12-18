// HTTP negotiation and subscription for saved scene broadcasts.

import type { Context } from "hono";
import { type createSceneStore, readStoredScene } from "../scenes";
import {
  BroadcastLimit,
  type BroadcastRegistry,
  OpusUnavailable,
} from "./broadcast";
import { hasFireLayer } from "./mix";
import { validStartTime } from "./renderer";

function numberParam(raw: string | undefined) {
  if (raw === undefined) return undefined;
  return /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)
    ? Number(raw)
    : Number.NaN;
}

function unavailable(context: Context) {
  return context.json(
    {
      error: {
        code: "format_unavailable",
        message: "Opus streaming is unavailable",
      },
    },
    406,
  );
}

export async function streamScene(
  context: Context,
  scenes: ReturnType<typeof createSceneStore>,
  broadcasts: BroadcastRegistry,
  ip: string,
  streamOpus: boolean,
  alexa = false,
  fire = false,
) {
  const requestedId = context.req.param("id") ?? "";
  const requestedFormat = context.req.query("f") ?? "mp3";
  if (requestedFormat !== "mp3" && requestedFormat !== "opus") {
    return context.json(
      {
        error: { code: "bad_format", message: "Unknown stream format" },
      },
      400,
    );
  }
  const format = requestedId.endsWith(".mp3") ? "mp3" : requestedFormat;
  if (format === "opus" && !streamOpus) return unavailable(context);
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
  const id = requestedId.replace(/\.mp3$/, "");
  const json = scenes.load(id);
  const scene = json === null ? null : readStoredScene(json);
  // With the flag off a fire scene reads as an unknown id.
  if (scene === null || (!fire && hasFireLayer(scene)))
    return context.json(
      { error: { code: "not_found", message: "Scene not found" } },
      404,
    );
  const headers: Record<string, string> = {
    "Content-Type": format === "opus" ? "audio/ogg; codecs=opus" : "audio/mpeg",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  };
  if (format === "mp3")
    headers["icy-name"] = `hold-please ${scene.name.replace(/[^ -~]/gu, " ")}`
      .slice(0, 128)
      .trimEnd();
  // Bun would otherwise advertise a zero Content-Length for the live stream.
  if (context.req.method === "HEAD")
    return context.body(null, 200, {
      ...headers,
      "Transfer-Encoding": "chunked",
    });
  try {
    const body = await broadcasts.subscribe({
      id,
      scene,
      seed: seed ?? scene.seed,
      t,
      ip,
      alexa,
      signal: context.req.raw.signal,
      sleepMin,
      format,
    });
    return context.body(body, 200, headers);
  } catch (e) {
    if (e instanceof OpusUnavailable) return unavailable(context);
    if (!(e instanceof BroadcastLimit)) throw e;
    context.header("Retry-After", String(e.retryAfter));
    return context.json(
      { error: { code: e.code, message: e.message } },
      e.status,
    );
  }
}
