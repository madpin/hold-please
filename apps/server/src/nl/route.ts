// Natural-language scene handler and shared-key quotas.
import type { Database } from "bun:sqlite";
import { type Scene, SceneSchema } from "@hold-please/scene";
import type { Context } from "hono";
import { z } from "zod";
import type { createSessionCookies } from "../llm/cookie";
import type { ExchangeFetch } from "../llm/exchange";
import type { EndpointDeps } from "../llm/safe-fetch";
import { createLimiter } from "../rate-limit";
import { boundedText } from "./body";
import { generate, type Mode, NlError } from "./client";

const request = z
  .strictObject({
    prompt: z.string().trim().min(1).max(500),
    base: SceneSchema.optional(),
    scene: SceneSchema.optional(),
  })
  .refine((v) => !(v.base && v.scene));
export function createNlRoute(options: {
  db: Database;
  now: () => number;
  cookies: ReturnType<typeof createSessionCookies>;
  models: string[];
  origin: string;
  fetcher: ExchangeFetch;
  endpoint: EndpointDeps;
  timeoutMs?: number;
  daily: number;
  key?: string;
}) {
  const { now, cookies, models } = options;
  const fallbackIp = createLimiter(5, 3600000, now);
  const site = createLimiter(15, 60000, now);
  let mode: Mode = "json_schema";
  const usage = options.db.query<{ fallback_calls: number }, [string]>(
    "SELECT fallback_calls FROM llm_usage WHERE day=?",
  );
  const increment =
    options.db.query(`INSERT INTO llm_usage(day,fallback_calls) VALUES (?,1)
    ON CONFLICT(day) DO UPDATE SET fallback_calls=fallback_calls+1`);
  function limit(retry: number) {
    if (retry)
      throw new NlError(429, "rate_limited", "Too many requests", retry);
  }
  // Reserve the shared call before sending it, including format probes and repairs.
  const reserve = options.db.transaction((ip: string, first: boolean) => {
    const time = now();
    const day = new Date(time).toISOString().slice(0, 10);
    if ((usage.get(day)?.fallback_calls ?? 0) >= options.daily)
      throw new NlError(
        429,
        "fallback_quota_exhausted",
        "The shared free quota is used up for today. Connect OpenRouter to continue.",
        Math.ceil((86400000 - (time % 86400000)) / 1000),
      );
    if (first) limit(fallbackIp.take(ip));
    limit(site.take("site"));
    increment.run(day);
  });
  async function complete(
    prompt: string,
    base: Scene | undefined,
    ip: string,
    session?: ReturnType<typeof cookies.openSession>,
    signal?: AbortSignal,
  ) {
    const connection =
      session ??
      (options.key
        ? {
            provider: "openrouter" as const,
            key: options.key,
            model: models[0],
            mode,
          }
        : null);
    if (!connection)
      throw new NlError(
        401,
        "llm_not_connected",
        "Connect OpenRouter or add an endpoint to use prompts",
      );
    let firstCall = true;
    const result = await generate(prompt, base, {
      ...options,
      connection,
      signal,
      shared: !session,
      beforeCall: session
        ? undefined
        : () => {
            reserve.immediate(ip, firstCall);
            firstCall = false;
          },
    });
    if (!session && result.mode !== connection.mode) mode = result.mode;
    return result;
  }
  return {
    async fallback(prompt: string, ip: string, signal: AbortSignal) {
      return (await complete(prompt, undefined, ip, undefined, signal)).scene;
    },
    stop() {
      fallbackIp.stop();
      site.stop();
    },
    async handle(context: Context, ip: string) {
      try {
        let body: unknown;
        try {
          if (Number(context.req.header("content-length")) > 4096)
            throw new RangeError();
          body = JSON.parse(await boundedText(context.req.raw.body, 4096));
        } catch (e) {
          if (e instanceof RangeError)
            throw new NlError(
              413,
              "body_too_large",
              "Request body exceeds 4 KB",
            );
        }
        const parsed = request.safeParse(body);
        if (!parsed.success)
          throw new NlError(
            400,
            "invalid_request",
            "Expected a prompt of 1–500 characters and an optional scene",
          );
        const session = cookies.openSession(context.req.header("cookie"));
        const result = await complete(
          parsed.data.prompt,
          parsed.data.base ?? parsed.data.scene,
          ip,
          session,
        );
        if (session && session.mode !== result.mode)
          context.header(
            "Set-Cookie",
            cookies.setCookie(
              cookies.sealSession({ ...session, mode: result.mode }),
            ),
          );

        return context.json({
          scene: result.scene,
          clamped: result.clamped,
          model: result.model,
          usage: result.usage,
          source: session ? "user" : "server",
        });
      } catch (e) {
        if (!(e instanceof NlError)) throw e;
        if (e.retry !== undefined)
          context.header("Retry-After", String(e.retry));
        return context.json(
          { error: { code: e.code, message: e.message } },
          e.status,
        );
      }
    },
  };
}
