// Server environment parsing and data directory checks.

import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rmdir } from "node:fs/promises";
import { join } from "node:path";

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

  const secret =
    env.SECRET ??
    (nodeEnv === "production" ? "" : randomBytes(32).toString("base64"));
  if (
    !/^[A-Za-z0-9+/]{43}=$/.test(secret) ||
    Buffer.from(secret, "base64").toString("base64") !== secret
  ) {
    throw new Error("SECRET must be a base64-encoded 32-byte key");
  }

  const proxyHopsValue = env.TRUST_PROXY_HOPS ?? "1";
  const trustProxyHops = Number(proxyHopsValue);
  if (!/^\d+$/.test(proxyHopsValue) || !Number.isSafeInteger(trustProxyHops)) {
    throw new Error("TRUST_PROXY_HOPS must be a non-negative integer");
  }

  return { nodeEnv, port, publicUrl, dataDir, secret, trustProxyHops };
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
