// Server environment parsing and data directory checks.

import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rmdir } from "node:fs/promises";
import { join } from "node:path";
import {
  DEFAULT_TIMELINE_BYTES,
  DEFAULT_TIMELINE_ENTRIES,
} from "./director-timeline";

function nonNegativeInteger(name: string, value: string) {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number))
    throw new Error(`${name} must be a non-negative integer`);
  return number;
}

export function parseConfig(env: Record<string, string | undefined>) {
  const nodeEnv = env.NODE_ENV ?? "development";
  if (
    nodeEnv !== "development" &&
    nodeEnv !== "test" &&
    nodeEnv !== "production"
  ) {
    throw new Error("NODE_ENV must be development, test, or production");
  }

  const portValue = env.PORT ?? "3000";
  const port = Number(portValue);
  if (!/^\d+$/.test(portValue) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }

  const dataDir = env.DATA_DIR ?? "/data";
  if (!dataDir.trim()) {
    throw new Error("DATA_DIR must be a non-empty path");
  }

  const publicUrlValue =
    env.PUBLIC_URL ??
    (nodeEnv === "production" ? "" : `http://localhost:${port}`);
  const publicUrl = URL.parse(publicUrlValue);
  if (
    !publicUrl ||
    (publicUrl.protocol !== "http:" && publicUrl.protocol !== "https:") ||
    publicUrl.username ||
    publicUrl.password ||
    publicUrl.search ||
    publicUrl.hash
  ) {
    throw new Error("PUBLIC_URL must be an absolute HTTP or HTTPS base URL");
  }

  const secretGenerated = env.SECRET === undefined;
  const secret =
    env.SECRET ??
    (nodeEnv === "production" ? "" : randomBytes(32).toString("base64"));
  if (
    !/^[A-Za-z0-9+/]{43}=$/.test(secret) ||
    Buffer.from(secret, "base64").toString("base64") !== secret
  ) {
    throw new Error("SECRET must be a base64-encoded 32-byte key");
  }

  const trustProxyHops = nonNegativeInteger(
    "TRUST_PROXY_HOPS",
    env.TRUST_PROXY_HOPS ?? "1",
  );
  const maxRenders = nonNegativeInteger("MAX_RENDERS", env.MAX_RENDERS ?? "2");
  const maxRenderUnits = nonNegativeInteger(
    "MAX_RENDER_UNITS",
    env.MAX_RENDER_UNITS ?? String(maxRenders),
  );
  const maxListeners = nonNegativeInteger(
    "MAX_LISTENERS",
    env.MAX_LISTENERS ?? "50",
  );

  const alexa = env.ALEXA_ENABLED ?? "0";
  if (alexa !== "0" && alexa !== "1")
    throw new Error("ALEXA_ENABLED must be 0 or 1");
  const alexaSkillId = env.ALEXA_SKILL_ID;
  if (alexa === "1" && !/^amzn1\.ask\.skill\.\S+$/.test(alexaSkillId ?? ""))
    throw new Error(
      "ALEXA_SKILL_ID must start with amzn1.ask.skill. and include a skill ID",
    );
  if (
    alexa === "1" &&
    nodeEnv === "production" &&
    (publicUrl.protocol !== "https:" || publicUrl.port)
  )
    throw new Error("Alexa requires an HTTPS PUBLIC_URL on port 443");
  const fire = env.FIRE_ENABLED ?? "0";
  if (fire !== "0" && fire !== "1") {
    throw new Error("FIRE_ENABLED must be 0 or 1");
  }
  const streamOpus = env.STREAM_OPUS ?? "1";
  if (streamOpus !== "0" && streamOpus !== "1") {
    throw new Error("STREAM_OPUS must be 0 or 1");
  }

  const llmModels = (
    env.LLM_MODELS ??
    "nvidia/nemotron-3.5-super-vl:free,z-ai/glm-5.3:free,google/gemma-4-31b-it:free,openrouter/free"
  )
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  if (!llmModels.length || llmModels.some((model) => model.length > 200)) {
    throw new Error("LLM_MODELS requires model names of 1 to 200 characters");
  }
  const daily = env.LLM_FALLBACK_DAILY ?? "40";
  if (!/^\d+$/.test(daily) || !Number.isSafeInteger(Number(daily)))
    throw new Error("LLM_FALLBACK_DAILY must be a non-negative integer");
  const privateHosts = env.ALLOW_PRIVATE_LLM_HOSTS ?? "0";
  if (privateHosts !== "0" && privateHosts !== "1") {
    throw new Error("ALLOW_PRIVATE_LLM_HOSTS must be 0 or 1");
  }

  return {
    ...(alexa === "1" ? { alexaEnabled: true, alexaSkillId } : {}),
    openrouterApiKey: env.OPENROUTER_API_KEY || undefined,
    llmModels,
    llmFallbackDaily: Number(daily),
    allowPrivateLlmHosts: privateHosts === "1",
    nodeEnv,
    port,
    publicUrl,
    dataDir,
    secret,
    secretGenerated,
    trustProxyHops,
    maxRenders,
    maxRenderUnits,
    fire: fire === "1",
    maxListeners,
    timelineCacheEntries: nonNegativeInteger(
      "TIMELINE_CACHE_ENTRIES",
      env.TIMELINE_CACHE_ENTRIES ?? String(DEFAULT_TIMELINE_ENTRIES),
    ),
    timelineCacheBytes: nonNegativeInteger(
      "TIMELINE_CACHE_BYTES",
      env.TIMELINE_CACHE_BYTES ?? String(DEFAULT_TIMELINE_BYTES),
    ),
    streamOpus: streamOpus === "1",
  };
}

export function configWarnings(config: ReturnType<typeof parseConfig>) {
  const warnings: string[] = [];
  if (
    config.alexaEnabled &&
    (config.publicUrl.protocol !== "https:" || config.publicUrl.port)
  )
    warnings.push("Alexa playback requires an HTTPS PUBLIC_URL on port 443");
  if (config.secretGenerated)
    warnings.push(
      "SECRET is not set; using an ephemeral secret, so LLM sessions end on restart",
    );
  if (config.nodeEnv === "production" && config.publicUrl.protocol === "http:")
    warnings.push(
      "PUBLIC_URL uses http: in production; the hp_llm cookie is sent without Secure",
    );
  return warnings;
}

export async function prepareDataDir(dataDir: string): Promise<void> {
  try {
    await mkdir(dataDir, { recursive: true });
    const probe = await mkdtemp(join(dataDir, ".write-check-"));
    await rmdir(probe);
  } catch {
    throw new Error(
      `DATA_DIR is not writable: ${dataDir}. Check the directory and its permissions.`,
    );
  }
}
