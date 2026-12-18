// HTTP boundary for authenticated Alexa skill requests.
import {
  type AnyScene,
  canonicalMixJSON,
  canonicalSceneJSON,
  hashMix,
  hashScene,
} from "@hold-please/scene";
import type { Context } from "hono";
import type { createSceneStore } from "../scenes";
import { handleAlexa } from "./handler";
import { createVerifier, Rejection, type VerificationDeps } from "./verify";
export function alexaRoute(options: {
  fire?: boolean;
  skillId: string;
  verification: VerificationDeps;
  scenes: ReturnType<typeof createSceneStore>;
  origin: URL;
  sign: (id: string, seed: string) => string;
  generate?: (
    ip: string,
    query: string,
    signal: AbortSignal,
  ) => Promise<AnyScene>;
}) {
  const { scenes, generate } = options;
  const fire = options.fire === true;
  const verify = createVerifier(options.skillId, options.verification);
  return async (c: Context, ip: string) => {
    let input: Awaited<ReturnType<typeof verify>>;
    try {
      input = await verify(c.req.raw);
    } catch (e) {
      const failure =
        e instanceof Rejection ? e : new Rejection(400, "request");
      console.warn(JSON.stringify({ reason: failure.reason }));
      const code =
        failure.status === 403
          ? "forbidden"
          : failure.status === 413
            ? "body_too_large"
            : "invalid_request";
      return c.json(
        { error: { code, message: "Alexa request rejected" } },
        failure.status,
      );
    }
    try {
      if (input.request.type === "System.ExceptionEncountered")
        console.warn(JSON.stringify({ reason: "system_exception" }));
      return c.json(
        await handleAlexa(input, {
          origin: options.origin,
          sign: options.sign,
          fire,
          load: (id) => scenes.load(id),
          save: (scene) =>
            (scene.v === 1
              ? scenes.save(
                  hashScene(scene),
                  scene.v,
                  canonicalSceneJSON(scene),
                  scene.name,
                )
              : scenes.save(
                  hashMix(scene),
                  2,
                  canonicalMixJSON(scene),
                  scene.name,
                )
            )?.id ?? null,
          generate:
            generate && ((query, signal) => generate(ip, query, signal)),
        }),
      );
    } catch {
      console.warn(JSON.stringify({ reason: "internal" }));
      return c.json(
        { error: { code: "server_error", message: "Alexa request failed" } },
        500,
      );
    }
  };
}
